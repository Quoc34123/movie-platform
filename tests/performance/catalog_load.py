"""Owned two-API load fixture; Python standard library plus Java 21 and Docker Compose."""
import argparse
import collections
import csv
import hashlib
import json
import math
import os
from pathlib import Path
import platform
import re
import subprocess
import sys
import time
import urllib.request
import urllib.error
import uuid


def percentile(values, quantile):
    ordered = sorted(values)
    return ordered[max(0, math.ceil(len(ordered) * quantile)-1)] if ordered else None


def summarize(rows, expected, elapsed):
    if len(rows) != expected or sorted(int(r["index"]) for r in rows) != list(range(expected)) or elapsed <= 0:
        raise ValueError("Incomplete, duplicate or invalid attempt accounting")
    statuses = collections.Counter(int(r["status"]) for r in rows)
    latencies = [float(r["latency_ms"]) for r in rows]
    if any(not math.isfinite(v) or v<0 for v in latencies): raise ValueError("Invalid latency")
    good = [float(r["latency_ms"]) for r in rows if int(r["status"]) == 200 and int(r["valid"]) == 1]
    upstreams = collections.Counter(r["upstream"] for r in rows if r["upstream"])
    return dict(attempts=expected, successes=len(good), statuses=dict(statuses),
                invalid_responses=sum(int(r["status"]) != 0 and int(r["valid"]) != 1 for r in rows),
                transport_errors=statuses[0], status_503_rate=statuses[503]/expected,
                error_rate=1-len(good)/expected, upstreams=dict(upstreams),
                p50_ms=percentile(latencies,.5), p95_ms=percentile(latencies,.95),
                p99_ms=percentile(latencies,.99), success_p95_ms=percentile(good,.95),
                dispatch_p95_ms=percentile([float(r["dispatch_ms"]) for r in rows],.95),
                dispatch_max_ms=max(float(r["dispatch_ms"]) for r in rows), wall_seconds=elapsed, rps=expected/elapsed)


def verdict(measurement, counts, cold):
    healthy = (measurement["successes"] == measurement["attempts"] and measurement["invalid_responses"] == 0
               and measurement["transport_errors"] == 0 and len(measurement["upstreams"]) == 2)
    expected_loads = 1 if cold else 0
    return dict(one_fill_all_success=healthy and counts["load"] == expected_loads,
                one_total_sql_query=healthy and counts.get("total_statement_calls",counts["payload_queries"] + counts["revision_queries"]) == 1,
                p95_under_100_ms=healthy and measurement["p95_ms"] < 100)


def reconcile_proxy(rows, prefix, expected, client_rows=None):
    measured = [r for r in rows if r.get("id", "").startswith(prefix+"-")]
    ids = {r["id"] for r in measured}
    wanted={prefix+"-"+str(i) for i in range(expected)}
    if len(measured)!=len(ids) or not ids.issubset(wanted): raise ValueError("Duplicate or unexpected proxy request")
    if client_rows is None and (len(measured) != expected or ids != wanted):
        raise ValueError("Proxy request count does not reconcile with attempts")
    if any("," in r["upstream"] for r in measured): raise ValueError("Hidden proxy retry")
    transport=[]
    if client_rows is not None:
        by_id={r["id"]:r for r in measured}
        for client in client_rows:
            row=by_id.get(prefix+"-"+str(client["index"]))
            if int(client["status"])==0:
                transport.append(dict(index=int(client["index"]),proxy_status=row["status"] if row else None))
            elif row is None or int(row["status"])!=int(client["status"]) or row["upstream"]!=client["upstream"]:
                raise ValueError("Received HTTP response does not match proxy observation")
    return dict(requests=len(measured),missing_proxy_requests=expected-len(measured),transport_observations=transport,
                upstreams=dict(collections.Counter(r["upstream"] for r in measured if r["upstream"] not in ["","-"])),
                statuses=dict(collections.Counter(str(r["status"]) for r in measured)),
                p95_ms=percentile([float(r.get("seconds",0))*1000 for r in measured],.95))


def command(args, *, timeout=120, log=None):
    result = subprocess.run([str(a) for a in args], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            text=True, encoding="utf-8", errors="replace", timeout=timeout)
    if log: Path(log).write_text(result.stdout, encoding="utf-8")
    if result.returncode: raise RuntimeError(f"Command failed ({result.returncode}): {args[0]}: {result.stdout[-2000:]}")
    return result.stdout.strip()


def get(url):
    with urllib.request.urlopen(url, timeout=10) as response: return response.read()


def parse_metrics(raw):
    values={}
    for labels,value in re.findall(r'^movie_catalog_cache(?:_total)?\{([^}]+)\}\s+(\S+)',raw,re.M):
        match=re.search(r'event="([^"]+)"',labels)
        if match: values[match.group(1)]=float(value)
    for labels,value in re.findall(r'^movie_catalog_cache_failure(?:_total)?\{([^}]+)\}\s+(\S+)',raw,re.M):
        tags=dict(re.findall(r'(\w+)="([^"]+)"',labels))
        values["failure:"+tags["stage"]+":"+tags["cause"]]=float(value)
    if "load" not in values: raise ValueError("Missing per-API cache load counter")
    return values


class Fixture:
    def __init__(self, root, jar, evidence):
        self.root, self.jar, self.evidence = root, jar, evidence
        self.project = "catalog-load-"+uuid.uuid4().hex[:10]
        self.manifest = evidence/"compose.json"
        # Include the tools profile in logs/ps/down, including after interrupted runs.
        # Explicit service lists still control which containers `up` starts.
        self.base = ["docker","compose","-p",self.project,"-f",str(self.manifest),"--profile","tools"]

    def compose(self, *args, **kwargs): return command(self.base+list(args), **kwargs)

    def sql(self, statement):
        return self.compose("exec","-T","postgres","psql","-Atq","-v","ON_ERROR_STOP=1","-U","movies","-d","movies","-c",statement)

    def port(self, service, target): return "http://"+self.compose("port",service,str(target)).strip()

    def api_cpu_state(self):
        ids={api:self.compose("ps","-q",api) for api in ["api1","api2"]}
        if any(not re.fullmatch(r"[0-9a-f]{64}",value) for value in ids.values()):
            raise ValueError("Expected exactly one running owned container per API")
        inspected={r["Id"]:r for r in json.loads(command(["docker","inspect",*ids.values()]))}
        for api,identifier in ids.items():
            container=inspected[identifier]
            labels=container["Config"].get("Labels") or {}
            if labels.get("com.docker.compose.project")!=self.project or labels.get("com.docker.compose.service")!=api:
                raise ValueError("Refusing CPU operation on an unowned API container")
            if not container["State"]["Running"]: raise ValueError("API container is not running")
        result={}
        for api,identifier in ids.items():
            container=inspected[identifier]
            maximum=self.compose("exec","-T",api,"cat","/sys/fs/cgroup/cpu.max")
            limit,period=maximum.split()
            cpus=container["HostConfig"]["NanoCpus"]/1e9
            if limit=="max" or int(period)<=0 or int(limit)/int(period)!=cpus:
                raise ValueError("Docker API quota differs from effective cgroup CPU quota")
            result[api]=dict(id=identifier,started_at=container["State"]["StartedAt"],cpus=cpus,cpu_max=maximum)
        return result

    def set_api_cpu(self, cpus):
        if cpus not in [1,2]: raise ValueError("Diagnostic API quota must be one or two CPUs")
        before=self.api_cpu_state()  # Verify ownership of both APIs before any mutation.
        changed=[value["id"] for value in before.values() if value["cpus"]!=cpus]
        if changed: command(["docker","update","--cpus",str(cpus),*changed])
        after=self.api_cpu_state()
        if any(value["cpus"]!=cpus or value["id"]!=before[api]["id"] or value["started_at"]!=before[api]["started_at"] for api,value in after.items()):
            raise ValueError("API CPU quota was not applied in place")
        return after

    def generator_command(self, placement, endpoint, count, concurrency, name, classes, prefix=None):
        if placement not in ["host","docker"]: raise ValueError("Unknown generator placement")
        def path(value):
            return str(value) if placement=="host" else "/evidence/"+value.resolve().relative_to(self.evidence.resolve()).as_posix()
        url=self.proxy if placement=="host" else "http://proxy:8080"
        argv=["java","-Xmx256m","-cp",path(classes),"CatalogLoad",url+endpoint,
              path(self.evidence/(name+"-expected.json")),str(count),str(concurrency),
              path(self.evidence/(name+".csv")),prefix or name,path(self.evidence/(name+"-seconds.txt"))]
        return argv if placement=="host" else self.base+["exec","-T","generator"]+argv

    def prepare(self):
        proxy = '''pid /tmp/nginx.pid;
worker_processes 2;
events { worker_connections 4096; }
http {
  client_body_temp_path /tmp/client_temp;
  proxy_temp_path /tmp/proxy_temp;
  log_format bench escape=json '{"id":"$http_x_request_id","status":$status,"upstream":"$upstream_addr","seconds":$request_time}';
  access_log /dev/stdout bench;
  upstream apis { server api1:8080; server api2:8080; keepalive 64; }
  server {
    listen 8080 backlog=4096;
    location /api/ {
      proxy_pass http://apis;
      proxy_http_version 1.1;
      proxy_set_header Connection "";
      proxy_set_header X-Request-ID $http_x_request_id;
      proxy_next_upstream off;
      proxy_connect_timeout 5s;
      proxy_read_timeout 35s;
      add_header X-Bench-Upstream $upstream_addr always;
    }
    location / { return 404; }
  }
}
'''
        (self.evidence/"nginx.conf").write_text(proxy,encoding="utf-8")
        api_env = {"SPRING_PROFILES_ACTIVE":"api","SPRING_DATASOURCE_URL":"jdbc:postgresql://postgres:5432/movies",
                   "SPRING_DATASOURCE_USERNAME":"movies","SPRING_DATASOURCE_PASSWORD":"public-load-fixture",
                   "SPRING_DATA_REDIS_HOST":"redis","MOVIE_JWT_SECRET":"public-load-fixture-signing-key-not-for-production",
                   "MOVIE_EMAIL_TOKEN_KEY":"MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=","MOVIE_AUTH_COOKIE_SECURE":"false"}
        services = {
            "generator":dict(image="eclipse-temurin:21-jre",mem_limit="512m",init=True,profiles=["tools"],
                             command=["sleep","infinity"],
                             volumes=[dict(type="bind",source=str(self.evidence),target="/evidence")]),
            "postgres":dict(image="postgres:17-alpine",cpus=1,mem_limit="512m",environment={"POSTGRES_DB":"movies","POSTGRES_USER":"movies","POSTGRES_PASSWORD":"public-load-fixture"},
                            command=["postgres","-c","shared_preload_libraries=pg_stat_statements","-c","pg_stat_statements.track=top"]),
            "redis":dict(image="redis:7-alpine",cpus=.25,mem_limit="128m",command=["redis-server","--maxmemory","96mb","--maxmemory-policy","noeviction"]),
            "proxy":dict(image="nginx/nginx-unprivileged:1.30.8-alpine3.24",cpus=.25,mem_limit="64m",ports=["127.0.0.1::8080"],
                         volumes=[dict(type="bind",source=str(self.evidence/"nginx.conf"),target="/etc/nginx/nginx.conf",read_only=True)])}
        for name in ["api1","api2"]:
            services[name]=dict(image="eclipse-temurin:21-jre",cpus=1,mem_limit="768m",init=True,
                command=["java","-Xmx512m","-jar","/app/app.jar"],environment=api_env,
                ports=["127.0.0.1::8080","127.0.0.1::9091"],
                volumes=[dict(type="bind",source=str(self.jar),target="/app/app.jar",read_only=True)])
            if getattr(self,"profile_jfr",False):
                services[name]["command"].insert(2,"-XX:StartFlightRecording=name=catalog,settings=/profile/catalog-profile.jfc,filename=/evidence/"+name+".jfr,dumponexit=true,maxsize=128m")
                services[name]["volumes"].extend([
                    dict(type="bind",source=str(self.evidence),target="/evidence"),
                    dict(type="bind",source=str(Path(__file__).with_name("catalog-profile.jfc").resolve()),target="/profile/catalog-profile.jfc",read_only=True)])
        self.manifest.write_text(json.dumps(dict(services=services),indent=2),encoding="utf-8")
        self.compose("config","--quiet")

    def finish_profiles(self):
        if not getattr(self,"profile_jfr",False): return
        self.compose("stop","-t","30","api1","api2",timeout=90,log=self.evidence/"profile-stop.log")
        for api in ["api1","api2"]:
            recording=self.evidence/(api+".jfr")
            if not recording.exists() or recording.stat().st_size<=4:
                raise RuntimeError("Missing or invalid JFR recording for "+api)
            with recording.open("rb") as source:
                if source.read(4)!=b"FLR\0": raise RuntimeError("Invalid JFR recording for "+api)

    def wait_http(self, url):
        last = None
        for _ in range(120):
            try: get(url); return
            except Exception as failure: last = type(failure).__name__; time.sleep(.5)
        raise RuntimeError(f"Fixture did not become ready: {url}: {last}")

    def start(self):
        self.compose("up","-d","postgres","redis",timeout=180)
        for _ in range(60):
            try: self.sql("SELECT 1"); break
            except RuntimeError: time.sleep(.5)
        else: raise RuntimeError("PostgreSQL not ready")
        for api in ["api1","api2"]:
            self.compose("up","-d",api,timeout=180)
            self.wait_http(self.port(api,8080)+"/api/v1/health")
        self.apis = {api:self.port(api,9091) for api in ["api1","api2"]}
        self.sql("""CREATE EXTENSION pg_stat_statements;
          INSERT INTO catalog_genres(id,name) SELECT md5('genre-'||n)::uuid,'Genre '||lpad(n::text,3,'0') FROM generate_series(1,50) n;
          INSERT INTO catalog_movies(id,title,synopsis,published,release_year)
            SELECT md5('movie-'||n)::uuid,'Load movie '||lpad(n::text,4,'0'),repeat('Synthetic legal benchmark metadata. ',20),n%5<>0,2000+n%25 FROM generate_series(1,1000) n;
          INSERT INTO catalog_movie_genres(movie_id,genre_id) SELECT md5('movie-'||n)::uuid,md5('genre-'||(1+n%50))::uuid FROM generate_series(1,1000) n;
          ANALYZE catalog_movies; ANALYZE catalog_genres; ANALYZE catalog_movie_genres;""")
        self.compose("up","-d","proxy",timeout=180)
        self.proxy=self.port("proxy",8080)
        self.wait_http(self.proxy+"/api/v1/health")

    def warmup(self):
        observations=[]
        try:
            for api in ["api1","api2"]:
                for endpoint in ["/api/v1/movies?limit=20","/api/v1/genres?limit=20"]:
                    self.compose("exec","-T","redis","redis-cli","FLUSHDB")
                    for attempt in range(10):
                        start=time.monotonic()
                        try:
                            body=get(self.port(api,8080)+endpoint)
                            page=json.loads(body)
                            if len(page["items"])!=20 or not page["nextCursor"]: raise ValueError("Fixture page size/cursor mismatch")
                            if "movies" in endpoint and any(item["published"] is not True for item in page["items"]):
                                raise ValueError("Draft leaked into public fixture")
                            observations.append(dict(api=api,endpoint=endpoint,attempt=attempt,status=200,seconds=time.monotonic()-start))
                            break
                        except urllib.error.HTTPError as failure:
                            observations.append(dict(api=api,endpoint=endpoint,attempt=attempt,status=failure.code,seconds=time.monotonic()-start))
                            if failure.code!=503: raise
                            time.sleep(.1)
                    else: raise RuntimeError("Catalog did not become available during bounded warm-up")
            actual=json.loads(self.sql("SELECT json_build_object('movies',(SELECT count(*) FROM catalog_movies),'published',(SELECT count(*) FROM catalog_movies WHERE published),'genres',(SELECT count(*) FROM catalog_genres))"))
            if actual!=dict(movies=1000,published=800,genres=50): raise ValueError("Fixture row counts differ")
        finally: (self.evidence/"warmup.json").write_text(json.dumps(observations,indent=2),encoding="utf-8")

    def metrics(self, raw_prefix=None):
        result={}
        for api,url in self.apis.items():
            raw=get(url+"/actuator/prometheus").decode()
            if raw_prefix:
                (self.evidence/(raw_prefix+"-"+api+".prom")).write_text(raw,encoding="utf-8")
            result[api]=parse_metrics(raw)
        return result

    def resources(self):
        result={}
        for service in ["api1","api2","postgres","redis","proxy"]+(["generator"] if getattr(self,"docker_generator",False) else []):
            try:
                raw=self.compose("exec","-T",service,"cat","/sys/fs/cgroup/cpu.stat","/sys/fs/cgroup/memory.events","/sys/fs/cgroup/memory.peak")
                values={}
                for line in raw.splitlines():
                    parts=line.split()
                    if len(parts)==2: values[parts[0]]=int(parts[1])
                    elif len(parts)==1: values["memory_peak_bytes"]=int(parts[0])
                result[service]=values
            except RuntimeError: result[service]=dict(unavailable=True)
        return result

    def statements(self):
        return json.loads(self.sql("""SELECT coalesce(json_agg(json_build_object('query',query,'calls',calls,'total_exec_ms',total_exec_time,
            'min_exec_ms',min_exec_time,'max_exec_ms',max_exec_time,'mean_exec_ms',mean_exec_time,'stddev_exec_ms',stddev_exec_time)), '[]'::json)
            FROM pg_stat_statements WHERE dbid=(SELECT oid FROM pg_database WHERE datname=current_database())
            AND query NOT ILIKE '%pg_stat_statements%'"""))

    def logs(self):
        raw=self.compose("logs","--no-color","--no-log-prefix","proxy")
        (self.evidence/"proxy.log").write_text(raw,encoding="utf-8")
        result=[]
        for line in raw.splitlines():
            if line.startswith('{'):
                try: result.append(json.loads(line))
                except json.JSONDecodeError: raise ValueError("Malformed proxy measurement row")
        return result


def sql_counts(statements):
    counts=dict(total_statement_calls=sum(int(r["calls"]) for r in statements),revision_queries=0,payload_queries=0,movie_page_queries=0,genre_hydration_queries=0,genre_page_queries=0,other_statement_calls=0)
    for row in statements:
        query=" ".join(row["query"].lower().split()); calls=int(row["calls"])
        if "select revision from catalog_cache_state" in query: counts["revision_queries"]+=calls
        elif "from catalog_movies where" in query: counts["movie_page_queries"]+=calls; counts["payload_queries"]+=calls
        elif "from catalog_movie_genres mg" in query: counts["genre_hydration_queries"]+=calls; counts["payload_queries"]+=calls
        elif "select id, name from catalog_genres" in query: counts["genre_page_queries"]+=calls; counts["payload_queries"]+=calls
        else: counts["other_statement_calls"]+=calls
    return counts


def run_scenario(fixture, name, endpoint, count, concurrency, cold, classes, placement="host"):
    print("Measuring "+name,flush=True)
    api_cpu=fixture.api_cpu_state()
    expected=get(fixture.proxy+endpoint)
    body=fixture.evidence/(name+"-expected.json"); body.write_bytes(expected)
    if cold: fixture.compose("exec","-T","redis","redis-cli","FLUSHDB")
    prefix=name+"-"+uuid.uuid4().hex[:6]
    csv_path=fixture.evidence/(name+".csv"); timing=fixture.evidence/(name+"-seconds.txt")
    argv=fixture.generator_command(placement,endpoint,count,concurrency,name,classes,prefix)
    with (fixture.evidence/(name+"-generator.log")).open("w",encoding="utf-8") as log:
        process=subprocess.Popen(argv,stdout=log,stderr=subprocess.STDOUT,creationflags=subprocess.CREATE_NO_WINDOW if os.name=="nt" else 0)
        try:
            ready=Path(str(csv_path)+".ready")
            for _ in range(900):
                if ready.exists(): break
                if process.poll() is not None: raise RuntimeError("Generator exited before ready; inspect its log")
                time.sleep(.1)
            else: raise RuntimeError("Generator ready barrier timed out")
            resources_before=fixture.resources()
            before=fixture.metrics(name+"-metrics-before" if getattr(fixture,"profile_jfr",False) else None)
            fixture.compose("exec","-T","redis","redis-cli","INFO","all",log=fixture.evidence/(name+"-redis-before.txt"))
            fixture.sql("SELECT pg_stat_statements_reset()")
            window_start=time.time()
            Path(str(csv_path)+".go").write_text("go",encoding="utf-8")
            if process.wait(timeout=90): raise RuntimeError("Generator failed; inspect its log")
            window_end=time.time()
        finally:
            if process.poll() is None:
                if placement=="docker": fixture.compose("stop","-t","5","generator")
                if process.poll() is None:
                    if os.name=="nt": command(["taskkill","/PID",process.pid,"/T","/F"])
                    else: process.kill()
                process.wait(timeout=15)
    with csv_path.open(encoding="utf-8") as source: rows=list(csv.DictReader(source))
    measurement=summarize(rows,count,float(timing.read_text(encoding="utf-8")))
    proxy_rows=fixture.logs()
    for _ in range(10):
        if sum(r.get("id","").startswith(prefix+"-") for r in proxy_rows)==count: break
        time.sleep(.5); proxy_rows=fixture.logs()
    statements=fixture.statements(); after=fixture.metrics(name+"-metrics-after" if getattr(fixture,"profile_jfr",False) else None)
    fixture.compose("exec","-T","redis","redis-cli","INFO","all",log=fixture.evidence/(name+"-redis-after.txt"))
    resources_after=fixture.resources()
    for suffix,value in [("sql",statements),("metrics-before",before),("metrics-after",after)]:
        (fixture.evidence/(name+"-"+suffix+".json")).write_text(json.dumps(value,indent=2),encoding="utf-8")
    proxy=reconcile_proxy(proxy_rows,prefix,count,rows)
    counts=sql_counts(statements)
    deltas={api:{event:after[api].get(event,0)-before[api].get(event,0) for event in set(before[api])|set(after[api])} for api in before}
    counts.update({event:sum(values.get(event,0) for values in deltas.values()) for event in {e for values in deltas.values() for e in values}})
    counts.setdefault("load",0)
    result=dict(name=name,endpoint=endpoint,generator=placement,api_cpu=api_cpu,cold_at_start=cold,concurrency=concurrency,measurement=measurement,counts=counts,
                per_api_metric_deltas=deltas,proxy=proxy,resources_before=resources_before,resources_after=resources_after,
                verdict=verdict(measurement,counts,cold))
    if getattr(fixture,"profile_jfr",False):
        result["profile_window"]=dict(start_epoch_seconds=window_start,end_epoch_seconds=window_end,
                                      note="Host UTC around go-file release and generator completion; includes polling/exec overhead")
    for suffix,value in [("result",result),("sql",statements),("metrics-before",before),("metrics-after",after)]:
        (fixture.evidence/(name+"-"+suffix+".json")).write_text(json.dumps(value,indent=2),encoding="utf-8")
    print(json.dumps(dict(name=name,successes=measurement["successes"],p95_ms=measurement["p95_ms"],loads=counts["load"],revision_sql=counts["revision_queries"],payload_sql=counts["payload_queries"])),flush=True)
    return result


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--skip-build",action="store_true",help="Reuse existing JAR; its hash is still recorded")
    parser.add_argument("--strict",action="store_true",help="Fail when one-fill/all-success target fails; measurement failures always fail")
    parser.add_argument("--generator",choices=["host","docker"],default="host",help="Run Java on the host or inside the owned Docker network")
    parser.add_argument("--profile-jfr",action="store_true",help="Record bounded per-API JFR and raw pool metrics; adds diagnostic overhead")
    comparison=parser.add_mutually_exclusive_group()
    comparison.add_argument("--compare-generators",action="store_true",help="Paired host/Docker/Docker/host cold-movie diagnosis, then Docker concurrency-50 control")
    comparison.add_argument("--compare-api-cpu",action="store_true",help="Docker generator; paired 1/2/2/1 API CPU quota cold bursts, then concurrency-50 controls at each quota")
    args=parser.parse_args()
    root=Path(__file__).resolve().parents[2]
    evidence=root/".artifacts"/"catalog-load"/(time.strftime("%Y%m%d-%H%M%S")+"-"+uuid.uuid4().hex[:6]); evidence.mkdir(parents=True)
    print("Evidence: "+str(evidence),flush=True)
    jar=root/"backend/target/backend-0.0.1-SNAPSHOT.jar"
    if not args.skip_build:
        wrapper=root/"backend"/("mvnw.cmd" if os.name=="nt" else "mvnw")
        # The wrapper expects its Maven project as cwd, not the caller's directory.
        result=subprocess.run([str(wrapper),"-f",str(root/"backend/pom.xml"),"-B","-Dmaven.test.skip=true","package"],
                              cwd=root/"backend",stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding="utf-8",errors="replace",timeout=180)
        (evidence/"build.log").write_text(result.stdout,encoding="utf-8")
        if result.returncode: raise RuntimeError("Backend packaging failed")
    fixture=Fixture(root,jar.resolve(strict=True),evidence)
    fixture.profile_jfr=args.profile_jfr
    results=[]
    try:
        fixture.prepare()
        classes=evidence/"classes"; classes.mkdir()
        command(["javac","-d",classes,Path(__file__).with_name("CatalogLoad.java")],log=evidence/"javac.log")
        metadata=dict(project=fixture.project,timestamp_utc=time.strftime("%Y-%m-%dT%H:%M:%SZ",time.gmtime()),git_head=command(["git","-C",root,"rev-parse","HEAD"]),
            git_status=command(["git","-C",root,"status","--short"]),jar_sha256=hashlib.sha256(jar.read_bytes()).hexdigest(),
            reused_jar=args.skip_build,platform=platform.platform(),host_logical_cpus=os.cpu_count(),
            docker=json.loads(command(["docker","info","--format","{{json .}}"])),
            java=command(["java","-version"]),generator="docker-api-cpu-comparison" if args.compare_api_cpu else "paired-host-docker" if args.compare_generators else args.generator,
            generator_environment="Recorded host JVM versus Docker Temurin Linux JVM on the same physical machine, both 256 MiB heap; not external load generation",
            dataset=dict(movies=1000,published=800,genres=50,memberships=1000))
        metadata["profile_jfr"]=args.profile_jfr
        if args.profile_jfr:
            configuration=Path(__file__).with_name("catalog-profile.jfc")
            (evidence/"catalog-profile.jfc").write_bytes(configuration.read_bytes())
            metadata["profile_configuration_sha256"]=hashlib.sha256(configuration.read_bytes()).hexdigest()
        (evidence/"metadata.json").write_text(json.dumps(metadata,indent=2),encoding="utf-8")
        fixture.start()
        if args.generator=="docker" or args.compare_generators or args.compare_api_cpu:
            fixture.compose("up","-d","generator",timeout=180)
            fixture.docker_generator=True
            (evidence/"generator-java.txt").write_text(fixture.compose("exec","-T","generator","java","-version"),encoding="utf-8")
        fixture.warmup()
        (evidence/"containers.json").write_text(fixture.compose("ps","--format","json"),encoding="utf-8")
        (evidence/"images.json").write_text(fixture.compose("images","--format","json"),encoding="utf-8")
        smoke=run_scenario(fixture,"sanity","/api/v1/movies?limit=20",20,2,True,classes,"docker" if args.compare_api_cpu else args.generator)
        if smoke["measurement"]["successes"]!=20 or len(smoke["measurement"]["upstreams"])!=2: raise RuntimeError("Small wiring run failed")
        scenarios=[
            ("movies-cold","/api/v1/movies?limit=20",1000,True),
            ("movies-warm","/api/v1/movies?limit=20",1000,False),
            ("genres-cold","/api/v1/genres?limit=20",1000,True),
            ("movies-control","/api/v1/movies?limit=20",50,False)]
        if args.compare_api_cpu:
            for name,cpus,concurrency,cold in [
                ("cpu1-before",1,1000,True),("cpu2-first",2,1000,True),
                ("cpu2-repeat",2,1000,True),("cpu1-after",1,1000,True),
                ("cpu1-control",1,50,False),("cpu2-control",2,50,False)]:
                fixture.set_api_cpu(cpus)
                results.append(run_scenario(fixture,name,"/api/v1/movies?limit=20",1000,concurrency,cold,classes,"docker"))
        elif args.compare_generators:
            for name,placement in [("host-before","host"),("docker-first","docker"),("docker-repeat","docker"),("host-after","host")]:
                results.append(run_scenario(fixture,name,"/api/v1/movies?limit=20",1000,1000,True,classes,placement))
            results.append(run_scenario(fixture,"docker-control","/api/v1/movies?limit=20",1000,50,False,classes,"docker"))
        else:
            for name,endpoint,concurrency,cold in scenarios:
                results.append(run_scenario(fixture,name,endpoint,1000,concurrency,cold,classes,args.generator))
        fixture.finish_profiles()
        summary=dict(measurement_complete=True,scenarios=results,
                     stampede_target_passed=all(r["verdict"]["one_fill_all_success"] for r in results),evidence=str(evidence))
        (evidence/"summary.json").write_text(json.dumps(summary,indent=2),encoding="utf-8")
        print("Measurement complete; stampede target="+str(summary["stampede_target_passed"]),flush=True)
        return 1 if args.strict and not summary["stampede_target_passed"] else 0
    finally:
        if fixture.manifest.exists():
            try: fixture.compose("logs","--no-color",log=evidence/"services.log")
            finally: fixture.compose("down","--volumes","--remove-orphans",timeout=120,log=evidence/"cleanup.log")


if __name__=="__main__":
    try: sys.exit(main())
    except Exception as failure:
        print(type(failure).__name__+": "+str(failure),file=sys.stderr)
        sys.exit(2)
