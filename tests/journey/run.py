"""Owned local browser journey: real API/worker/SMTP/DB/storage, simulated Stripe."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import time
import urllib.request
import uuid

# Logs and evidence are UTF-8 on Windows as well as Unix.
def write(path, text):
    path.write_text(text, encoding="utf-8")

ROOT=Path(__file__).resolve().parents[2]
EVIDENCE=ROOT/'.artifacts/viewer-journey'/(time.strftime('%Y%m%d-%H%M%S')+'-'+uuid.uuid4().hex[:6])


def command(argv,timeout=180,include_stderr=False):
    result=subprocess.run([str(v) for v in argv],cwd=ROOT,capture_output=True,text=True,encoding='utf-8',errors='replace',timeout=timeout)
    if result.returncode: raise RuntimeError(str(argv[0])+': '+result.stdout[-1500:]+result.stderr[-1500:])
    return (result.stdout+result.stderr if include_stderr else result.stdout).strip()


def free_port():
    with socket.socket() as listener:
        listener.bind(('127.0.0.1',0)); return listener.getsockname()[1]


def wait(url,process=None):
    for _ in range(180):
        if process and process.poll() is not None: raise RuntimeError('Owned process exited during startup')
        try:
            with urllib.request.urlopen(url,timeout=2) as response:
                if response.status==200: return
        except (OSError,ValueError): time.sleep(.5)
    raise RuntimeError('Fixture did not become ready: '+url)


def main():
    EVIDENCE.mkdir(parents=True); print('Evidence: '+str(EVIDENCE),flush=True)
    # Build the exact checked-out sources before starting any disposable services.
    write(EVIDENCE/'frontend-build.log',command([shutil.which('npm.cmd' if os.name=='nt' else 'npm'),'--prefix','frontend','run','build']))
    write(EVIDENCE/'backend-build.log',command([str(ROOT/'backend'/('mvnw.cmd' if os.name=='nt' else 'mvnw')),'-f','backend/pom.xml','-DskipTests','package'],timeout=300))
    project='viewer-journey-'+uuid.uuid4().hex[:10]
    manifest=EVIDENCE/'compose.json'
    services={
        'postgres':dict(image='postgres:17-alpine',mem_limit='512m',environment=dict(POSTGRES_DB='movies',POSTGRES_USER='movies',POSTGRES_PASSWORD='public-journey-fixture'),ports=['127.0.0.1::5432']),
        'redis':dict(image='redis:7-alpine',mem_limit='128m',ports=['127.0.0.1::6379']),
        'mailpit':dict(image='axllent/mailpit:latest',mem_limit='128m',ports=['127.0.0.1::1025','127.0.0.1::8025']),
        'minio':dict(image='pgsty/minio:RELEASE.2026-08-04T00-00-00Z',mem_limit='256m',environment=dict(MINIO_ROOT_USER='journeyadmin',MINIO_ROOT_PASSWORD='public-journey-storage'),command=['server','/data'],ports=['127.0.0.1::9000']),
    }
    write(manifest,json.dumps(dict(services=services),indent=2))
    base=['docker','compose','-p',project,'-f',manifest]
    def compose(*args,**kwargs): return command(base+list(args),**kwargs)
    def port(service,target): return compose('port',service,str(target)).rsplit(':',1)[1]
    def sql(statement): return compose('exec','-T','postgres','psql','-Atq','-v','ON_ERROR_STOP=1','-U','movies','-d','movies','-c',statement)
    processes=[]; logs=[]; helpers=[]
    def helper(args):
        name=project+'-helper-'+str(len(helpers)); helpers.append(name)
        return ['docker','run','--rm','--name',name,'--label','com.docker.compose.project='+project]+args
    def launch(argv,name,env):
        output=(EVIDENCE/(name+'.log')).open('w',encoding='utf-8'); logs.append(output)
        process=subprocess.Popen([str(a) for a in argv],cwd=ROOT,stdout=output,stderr=subprocess.STDOUT,env=env,
                                 creationflags=subprocess.CREATE_NO_WINDOW if os.name=='nt' else 0)
        processes.append(process); return process
    try:
        compose('up','-d',timeout=180)
        for _ in range(60):
            try: sql('SELECT 1'); break
            except RuntimeError: time.sleep(.5)
        else: raise RuntimeError('PostgreSQL unavailable')
        pg,redis,smtp,mail,storage=[port(*args) for args in [('postgres',5432),('redis',6379),('mailpit',1025),('mailpit',8025),('minio',9000)]]
        wait('http://127.0.0.1:'+storage+'/minio/health/live')
        api_port,web_port,simulation_port=free_port(),free_port(),free_port()
        api='http://127.0.0.1:'+str(api_port); web='http://127.0.0.1:'+str(web_port)
        simulation='http://127.0.0.1:'+str(simulation_port)+'/stripe'
        env=os.environ.copy()
        sim=launch([shutil.which('postman'),'simulation','run','postman/simulations/billing-sandbox/billing-sandbox.sim.yaml','--port',simulation_port,'--output','ndjson','--no-history'],'simulation',env)
        # A fixture contract GET proves routing and headers, rather than only an open port.
        for _ in range(90):
            if sim.poll() is not None: raise RuntimeError('Simulation exited')
            try:
                req=urllib.request.Request(simulation+'/v1/prices/price_fixture',headers={'Authorization':'Bearer sk_test_public_fixture','Stripe-Version':'2025-06-30.basil'})
                with urllib.request.urlopen(req,timeout=4) as response:
                    if response.status==200: break
            except OSError: time.sleep(.5)
        else: raise RuntimeError('Simulation did not route Stripe fixture')
        shared=['--spring.datasource.url=jdbc:postgresql://127.0.0.1:'+pg+'/movies','--spring.datasource.username=movies','--spring.datasource.password=public-journey-fixture',
                '--spring.data.redis.host=127.0.0.1','--spring.data.redis.port='+redis,'--movie.identity.jwt-secret=public-journey-signing-key-not-for-production',
                '--movie.identity.email-key=MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=','--movie.identity.cookie-secure=false','--movie.identity.public-url='+web,
                '--spring.mail.host=127.0.0.1','--spring.mail.port='+smtp,'--movie.billing.secret-key=sk_test_public_fixture','--movie.billing.price=price_fixture',
                '--movie.billing.webhook-secret=whsec_public_fixture','--movie.billing.endpoint='+simulation,
                '--movie.media.delivery-signing-key=public-journey-delivery-signing-key-0001','--movie.media.edge-secret=public-journey-delivery-edge-key-0000001',
                '--movie.media.endpoint=http://127.0.0.1:'+storage,'--movie.media.upload-endpoint=http://127.0.0.1:'+storage,'--movie.media.region=us-east-1','--movie.media.bucket=movie-platform-media',
                '--movie.media.access-key=journeyadmin','--movie.media.secret-key=public-journey-storage']
        jar=ROOT/'backend/target/backend-0.0.1-SNAPSHOT.jar'
        api_process=launch(['java','-Xmx512m','-jar',jar,'--spring.profiles.active=api,billing-test','--server.address=127.0.0.1','--server.port='+str(api_port),'--management.server.port=0',*shared],'api',env)
        wait(api+'/api/v1/health',api_process)
        launch(['java','-Xmx384m','-jar',jar,'--spring.profiles.active=worker,billing-test',*shared],'worker',env)
        movie,asset,generation,admin,foreign=[str(uuid.uuid4()) for _ in range(5)]
        hls=EVIDENCE/'hls'; (hls/'240').mkdir(parents=True)
        # Synthetic color/sine fixture: no third-party video or upload acceptance claim.
        command(helper(['--cpus','1','--memory','256m','-v',str(hls)+':/hls','alpine:3.24','sh','-ec',
                 'apk add --no-cache ffmpeg\nexec ffmpeg -hide_banner -loglevel error -f lavfi -i testsrc2=size=426x240:rate=24 -f lavfi -i sine=frequency=440:sample_rate=48000 -t 30 -c:v libx264 -preset ultrafast -pix_fmt yuv420p -g 48 -c:a aac -hls_time 2 -hls_playlist_type vod -hls_segment_filename /hls/240/segment%05d.ts /hls/240/index.m3u8']),timeout=300)
        write(hls/'master.m3u8','#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000000,RESOLUTION=426x240\n240/index.m3u8\n')
        aws=['--network',project+'_default','-v',str(hls)+':/hls:ro','-e','AWS_ACCESS_KEY_ID=journeyadmin','-e','AWS_SECRET_ACCESS_KEY=public-journey-storage','-e','AWS_DEFAULT_REGION=us-east-1','public.ecr.aws/aws-cli/aws-cli:2.39.6','--endpoint-url','http://minio:9000','--no-cli-pager']
        command(helper(aws+['s3api','create-bucket','--bucket','movie-platform-media']))
        command(helper(aws+['s3','cp','/hls','s3://movie-platform-media/hls/'+asset+'/'+generation+'/','--recursive']))
        sql("INSERT INTO identity_accounts(id,email,password_hash,role,email_verified) VALUES ('"+admin+"','fixture-owner@example.test','unused','ADMIN',true);")
        sql("INSERT INTO identity_profiles(id,account_id,slot,name) VALUES ('"+foreign+"','"+admin+"',1,'Foreign fixture profile');")
        sql("INSERT INTO catalog_movies(id,title,published) VALUES ('"+movie+"','Journey synthetic film',true);")
        sql("INSERT INTO media_assets(id,movie_id,created_by,state,expected_bytes,content_type,object_key,verified_etag,uploaded_at,playable,manifest_key) VALUES ('"+asset+"','"+movie+"','"+admin+"','ready',4,'video/mp4','originals/fixture.mp4','fixture',CURRENT_TIMESTAMP,true,'hls/"+asset+"/"+generation+"/master.m3u8');")
        env.update(JOURNEY_API=api,JOURNEY_PORT=str(web_port),JOURNEY_DIST=str(ROOT/'frontend/dist'),JOURNEY_EDGE='public-journey-delivery-edge-key-0000001',
                   JOURNEY_BASE=web,JOURNEY_MAIL='http://127.0.0.1:'+mail,JOURNEY_MOVIE=movie,JOURNEY_FOREIGN_PROFILE=foreign,JOURNEY_EVIDENCE=str(EVIDENCE))
        server=launch(['node','tests/journey/web.mjs'],'web',env); wait(web,server)
        write(EVIDENCE/'metadata.json',json.dumps(dict(project=project,jar_sha256=hashlib.sha256(jar.read_bytes()).hexdigest(),git_head=command(['git','rev-parse','HEAD']),
            frontend_sha256={str(p.relative_to(ROOT/'frontend/dist')):hashlib.sha256(p.read_bytes()).hexdigest() for p in (ROOT/'frontend/dist').rglob('*') if p.is_file()},
            source_status=command(['git','status','--short']),mode='local-browser-real-services-simulated-stripe',ready_media_seeded=True),indent=2))
        browser=launch(['node','frontend/e2e/viewer-journey.mjs'],'browser',env)
        if browser.wait(timeout=240): raise RuntimeError('Browser journey failed; inspect browser.log and failure.png')
        write(EVIDENCE/'jobs.txt',sql('SELECT type,status,attempts FROM platform_jobs ORDER BY created_at'))
        write(EVIDENCE/'progress.txt',sql('SELECT position_seconds,duration_seconds,completed,last_sequence FROM activity_watch_progress ORDER BY updated_at'))
        open_sessions=int(sql('SELECT count(*) FROM playback_sessions WHERE NOT closed'))
        write(EVIDENCE/'sessions.json',json.dumps(dict(open_sessions=open_sessions)))
        if open_sessions: raise RuntimeError('Stop left an open playback session')
        print('PASS: local viewer journey; see summary.json. Real Stripe/Admin upload/deployed Nginx remain separate.',flush=True)
    finally:
        stop_errors=[]
        for process in reversed(processes):
            try:
                if process.poll() is None:
                    if os.name=='nt': command(['taskkill','/PID',process.pid,'/T','/F'])
                    else: process.terminate()
                    process.wait(timeout=15)
            except (OSError,RuntimeError,subprocess.TimeoutExpired) as error: stop_errors.append(str(error))
        for output in logs: output.close()
        for name in helpers:
            # Completed --rm helpers are absent; only target names allocated by this run.
            try:
                result=subprocess.run(['docker','rm','-f',name],capture_output=True,text=True,timeout=30)
                if result.returncode and 'No such container' not in result.stderr:
                    stop_errors.append(result.stderr)
            except (OSError,subprocess.TimeoutExpired) as error: stop_errors.append(str(error))
        try: write(EVIDENCE/'services.log',compose('logs','--no-color'))
        finally: write(EVIDENCE/'cleanup.log',compose('down','--volumes','--remove-orphans',include_stderr=True))
        remaining=command(['docker','ps','-aq','--filter','label=com.docker.compose.project='+project])
        networks=command(['docker','network','ls','-q','--filter','label=com.docker.compose.project='+project])
        write(EVIDENCE/'cleanup.json',json.dumps(dict(remaining_containers=remaining.splitlines(),remaining_networks=networks.splitlines()),indent=2))
        if remaining or networks: stop_errors.append('Owned Docker resources remain; inspect cleanup.json')
        if stop_errors: raise RuntimeError('Owned process cleanup errors: '+'; '.join(stop_errors))


if __name__=='__main__': main()
