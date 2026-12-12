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
        movie,admin,foreign=[str(uuid.uuid4()) for _ in range(3)]
        fixtures=EVIDENCE/'sources'; fixtures.mkdir()
        # Reuse only the FFmpeg/JRE runtime, mounting the freshly built application JAR.
        # A stale image's application code is never executed.
        worker_image=os.environ.get('JOURNEY_WORKER_IMAGE','movie-platform-worker:local')
        if subprocess.run(['docker','image','inspect',worker_image],capture_output=True).returncode:
            write(EVIDENCE/'worker-image-build.log',command(['docker','build','--target','worker','-t',worker_image,'backend'],timeout=900,include_stderr=True))
        write(EVIDENCE/'worker-image.json',command(['docker','image','inspect',worker_image]))
        for name,duration,color in [('full',90,'testsrc2=size=426x240:rate=24'),('trailer',6,'color=c=blue:size=426x240:rate=24')]:
            fixture_user=[] if os.name=='nt' else ['--user',str(os.getuid())+':'+str(os.getgid())]
            write(EVIDENCE/(name+'-generation.log'),command(helper(['--cpus','1','--memory','256m',*fixture_user,'-v',str(fixtures)+':/fixtures','--entrypoint','ffmpeg',worker_image,
                    '-hide_banner','-loglevel','error','-f','lavfi','-i',color,'-f','lavfi','-i','sine=frequency=440:sample_rate=48000',
                    '-t',str(duration),'-c:v','libx264','-threads','1','-preset','ultrafast','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart','/fixtures/'+name+'.mp4']),timeout=300,include_stderr=True))
        aws=['--network',project+'_default','-e','AWS_ACCESS_KEY_ID=journeyadmin','-e','AWS_SECRET_ACCESS_KEY=public-journey-storage','-e','AWS_DEFAULT_REGION=us-east-1','public.ecr.aws/aws-cli/aws-cli:2.39.6','--endpoint-url','http://minio:9000','--no-cli-pager']
        command(helper(aws+['s3api','create-bucket','--bucket','movie-platform-media']))
        # A private, run-owned proxy shares loopback with the non-root worker so the
        # existing loopback-only billing-test adapter can reach the host simulation.
        proxy=EVIDENCE/'stripe-proxy.conf'
        write(proxy,'server { listen 4500; location /stripe/ { proxy_pass http://host.docker.internal:'+str(simulation_port)+'/stripe/; } }\n')
        services['stripe-proxy']=dict(image='nginx/nginx-unprivileged:1.30.8-alpine3.24',mem_limit='64m',volumes=[str(proxy)+':/etc/nginx/conf.d/default.conf:ro'])
        excluded=('--spring.datasource.url=','--spring.data.redis.host=','--spring.data.redis.port=','--spring.mail.host=','--spring.mail.port=','--movie.billing.endpoint=','--movie.media.endpoint=','--movie.media.upload-endpoint=')
        worker_shared=[arg for arg in shared if not arg.startswith(excluded)]+[
            '--spring.datasource.url=jdbc:postgresql://postgres:5432/movies','--spring.data.redis.host=redis','--spring.data.redis.port=6379',
            '--spring.mail.host=mailpit','--spring.mail.port=1025','--movie.billing.endpoint=http://127.0.0.1:4500/stripe',
            '--movie.media.endpoint=http://minio:9000','--movie.media.upload-endpoint=http://minio:9000']
        services['worker']=dict(image=worker_image,mem_limit='512m',cpus=1,network_mode='service:stripe-proxy',depends_on=['stripe-proxy'],
            volumes=[str(jar)+':/acceptance/app.jar:ro'],entrypoint=['java','-Xmx320m','-jar','/acceptance/app.jar'],
            command=['--spring.profiles.active=worker,billing-test',*worker_shared])
        write(manifest,json.dumps(dict(services=services),indent=2)); compose('up','-d','stripe-proxy','worker')
        worker_uid=compose('exec','-T','worker','id','-u')
        if not worker_uid.isdigit() or int(worker_uid)==0: raise RuntimeError('Acceptance worker must run without root')
        write(EVIDENCE/'worker-runtime.txt','uid='+worker_uid+'\n'+compose('exec','-T','worker','ffmpeg','-version')+'\n'+compose('exec','-T','worker','ffprobe','-version'))
        sql("CREATE EXTENSION IF NOT EXISTS pgcrypto; INSERT INTO identity_accounts(id,email,password_hash,role,email_verified) VALUES ('"+admin+"','fixture-owner@example.test','{bcrypt}' || crypt('Public-journey-admin-password-42',gen_salt('bf',4)),'ADMIN',true);")
        sql("INSERT INTO identity_profiles(id,account_id,slot,name) VALUES ('"+foreign+"','"+admin+"',1,'Foreign fixture profile');")
        sql("INSERT INTO catalog_movies(id,title,published) VALUES ('"+movie+"','Journey synthetic film',true);")
        env.update(JOURNEY_API=api,JOURNEY_PORT=str(web_port),JOURNEY_DIST=str(ROOT/'frontend/dist'),JOURNEY_EDGE='public-journey-delivery-edge-key-0000001',
                   JOURNEY_BASE=web,JOURNEY_MAIL='http://127.0.0.1:'+mail,JOURNEY_MOVIE=movie,JOURNEY_FOREIGN_PROFILE=foreign,JOURNEY_EVIDENCE=str(EVIDENCE),JOURNEY_SOURCES=str(fixtures),JOURNEY_SIMULATION=simulation)
        server=launch(['node','tests/journey/web.mjs'],'web',env); wait(web,server)
        write(EVIDENCE/'metadata.json',json.dumps(dict(project=project,jar_sha256=hashlib.sha256(jar.read_bytes()).hexdigest(),git_head=command(['git','rev-parse','HEAD']),
            frontend_sha256={str(p.relative_to(ROOT/'frontend/dist')):hashlib.sha256(p.read_bytes()).hexdigest() for p in (ROOT/'frontend/dist').rglob('*') if p.is_file()},
            source_status=command(['git','status','--short']),mode='local-browser-real-services-simulated-stripe',ready_media_seeded=False),indent=2))
        browser=launch(['node','frontend/e2e/viewer-journey.mjs'],'browser',env)
        if browser.wait(timeout=600): raise RuntimeError('Browser journey failed; inspect browser.log and failure.png')
        # Saved API assertions use distinct run-owned accounts, never the deleted
        # browser account or credentials supplied by the operator.
        for collection,premium in [('free-trailers',False),('watch-progress',True),('account-deletion',False)]:
            fixture_account,fixture_profile,checkout=[str(uuid.uuid4()) for _ in range(3)]
            fixture_email=fixture_account+'@example.test'
            sql("INSERT INTO identity_accounts(id,email,password_hash,role,email_verified) VALUES ('"+fixture_account+"','"+fixture_email+"','{bcrypt}' || crypt('Public-collection-password-42',gen_salt('bf',4)),'VIEWER',true);"
                "INSERT INTO identity_profiles(id,account_id,slot,name) VALUES ('"+fixture_profile+"','"+fixture_account+"',1,'Collection fixture');")
            if premium:
                sql("INSERT INTO billing_accounts(account_id,checkout_id,checkout_expires_at,status,period_end) VALUES ('"+fixture_account+"','"+checkout+"',CURRENT_TIMESTAMP+INTERVAL '1 hour','active',CURRENT_TIMESTAMP+INTERVAL '1 day');")
            write(EVIDENCE/(collection+'-postman.log'),command([shutil.which('postman'),'collection','run','postman/collections/'+collection,
                '--env-var','base_url='+api,'--env-var','email='+fixture_email,'--env-var','password=Public-collection-password-42',
                '--env-var','profile_id='+fixture_profile,'--env-var','movie_id='+movie,'--env-var','deletion_confirmation=DELETE','--no-report-events'],timeout=120,include_stderr=True))
        for _ in range(60):
            incomplete=int(sql("SELECT count(*) FROM platform_jobs WHERE type IN ('billing.sync','identity.delete-account') AND status<>'succeeded'"))
            if int(sql('SELECT count(*) FROM identity_account_deletions WHERE completed_at IS NULL'))==0 and incomplete==0: break
            time.sleep(.5)
        write(EVIDENCE/'jobs.txt',sql('SELECT type,status,attempts FROM platform_jobs ORDER BY created_at'))
        write(EVIDENCE/'progress.txt',sql('SELECT position_seconds,duration_seconds,completed,last_sequence FROM activity_watch_progress ORDER BY updated_at'))
        write(EVIDENCE/'media.txt',sql('SELECT kind,state,playable FROM media_assets ORDER BY created_at'))
        write(EVIDENCE/'deletion.txt',sql('SELECT account_id,completed_at IS NOT NULL FROM identity_account_deletions'))
        write(EVIDENCE/'billing-cleanup.txt',sql('SELECT deletion_requested,provider_closed_at IS NOT NULL,checkout_url IS NULL FROM billing_accounts'))
        if int(sql('SELECT count(*) FROM identity_account_deletions WHERE completed_at IS NULL')): raise RuntimeError('Provider cleanup remains pending')
        if incomplete: raise RuntimeError('Billing/deletion jobs did not finish; inspect jobs.txt')
        # The browser posts a distinct late signed event after deletion. Require
        # actual worker consumption and retain the deleted account's tombstone.
        if int(sql("SELECT count(*) FROM billing_events WHERE id LIKE 'evt_late_%'"))!=1: raise RuntimeError('Expected one distinct late event')
        if int(sql("SELECT count(*) FROM billing_accounts WHERE deletion_requested AND (provider_closed_at IS NULL OR checkout_url IS NOT NULL)")): raise RuntimeError('Deleted provider tombstone changed')
        open_sessions=int(sql('SELECT count(*) FROM playback_sessions WHERE NOT closed'))
        write(EVIDENCE/'sessions.json',json.dumps(dict(open_sessions=open_sessions)))
        if open_sessions: raise RuntimeError('Stop left an open playback session')
        print('PASS: Admin uploads and local viewer journey; see summary.json. Real Stripe/deployed Nginx remain separate.',flush=True)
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
