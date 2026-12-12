import unittest
import os
import uuid
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from catalog_load import Fixture, command, summarize, verdict, reconcile_proxy, sql_counts, parse_metrics


class MeasurementTests(unittest.TestCase):
    def test_jfr_is_opt_in_and_uses_owned_evidence_without_changing_jre_or_quota(self):
        with TemporaryDirectory() as directory:
            evidence=Path(directory)
            fixture=Fixture(evidence,evidence/"app.jar",evidence)
            fixture.compose=lambda *args,**kwargs: ""
            fixture.prepare()
            plain=json.loads(fixture.manifest.read_text())
            self.assertFalse(any("StartFlightRecording" in arg for arg in plain["services"]["api1"]["command"]))
            fixture.profile_jfr=True
            fixture.prepare()
            profiled=json.loads(fixture.manifest.read_text())
            for api in ["api1","api2"]:
                service=profiled["services"][api]
                self.assertEqual(service["image"],plain["services"][api]["image"])
                self.assertEqual(service["cpus"],1)
                self.assertTrue(any("filename=/evidence/"+api+".jfr" in arg for arg in service["command"]))
                self.assertTrue(any(v["target"]=="/evidence" and v["source"]==str(evidence) for v in service["volumes"]))

    def test_jfr_collection_requires_both_nonempty_recordings_after_graceful_stop(self):
        with TemporaryDirectory() as directory:
            evidence=Path(directory)
            fixture=Fixture(evidence,evidence/"app.jar",evidence)
            fixture.profile_jfr=True
            calls=[]
            fixture.compose=lambda *args,**kwargs: calls.append(args) or ""
            with self.assertRaisesRegex(RuntimeError,"recording"):
                fixture.finish_profiles()
            self.assertIn(("stop","-t","30","api1","api2"),calls)
            (evidence/"api1.jfr").write_bytes(b"FLR\0recording")
            with self.assertRaisesRegex(RuntimeError,"api2"):
                fixture.finish_profiles()
            (evidence/"api2.jfr").write_bytes(b"FLR\0recording")
            fixture.finish_profiles()

    def test_failure_metrics_keep_stage_and_cause_separate_from_legacy_events(self):
        values=parse_metrics('''movie_catalog_cache_total{event="load"} 2.0
movie_catalog_cache_total{event="redis_unavailable"} 3.0
movie_catalog_cache_failure_total{cause="timeout",stage="redis_read"} 7.0
movie_catalog_cache_failure_total{stage="revision_admission",cause="capacity"} 11.0
''')
        self.assertEqual(values,{"load":2,"redis_unavailable":3,"failure:redis_read:timeout":7,"failure:revision_admission:capacity":11})

    @unittest.skipUnless(os.environ.get("CATALOG_DOCKER_TESTS")=="1","Opt-in owned Docker lifecycle check")
    def test_owned_cpu_updates_and_teardown_remove_profiled_generator_and_network(self):
        evidence=Path(__file__).resolve().parents[2]/".artifacts"/"catalog-load"/("cleanup-check-"+uuid.uuid4().hex[:8])
        evidence.mkdir(parents=True)
        fixture=Fixture(evidence,evidence/"unused.jar",evidence)
        try:
            fixture.prepare()
            manifest=json.loads(fixture.manifest.read_text(encoding="utf-8"))
            for api in ["api1","api2"]:
                manifest["services"][api]=dict(image="eclipse-temurin:21-jre",cpus=1,mem_limit="64m",command=["sleep","infinity"])
            fixture.manifest.write_text(json.dumps(manifest),encoding="utf-8")
            fixture.compose("up","-d","--pull","never","generator","api1","api2")
            self.assertTrue(command(["docker","ps","-q","--filter","label=com.docker.compose.project="+fixture.project]))
            initial=fixture.api_cpu_state()
            self.assertEqual([v["cpus"] for v in initial.values()],[1,1])
            for quota in [2,1]:
                changed=fixture.set_api_cpu(quota)
                self.assertEqual([v["cpus"] for v in changed.values()],[quota,quota])
                self.assertEqual({k:v["id"] for k,v in changed.items()},{k:v["id"] for k,v in initial.items()})
                for value in changed.values():
                    limit,period=map(int,value["cpu_max"].split())
                    self.assertEqual(limit/period,quota)
            with self.assertRaises(ValueError): fixture.set_api_cpu(0)
            owned_project=fixture.project
            try:
                fixture.project="different-project"
                with self.assertRaises(ValueError): fixture.set_api_cpu(2)
            finally: fixture.project=owned_project
            self.assertEqual([v["cpus"] for v in fixture.api_cpu_state().values()],[1,1])
            fixture.compose("down","--volumes","--remove-orphans")
            self.assertEqual(command(["docker","ps","-aq","--filter","label=com.docker.compose.project="+fixture.project]),"")
            self.assertEqual(command(["docker","network","ls","-q","--filter","label=com.docker.compose.project="+fixture.project]),"")
        finally:
            command(["docker","compose","-p",fixture.project,"-f",fixture.manifest,"--profile","tools","down","--volumes","--remove-orphans"],log=evidence/"cleanup.log")

    def test_docker_generator_uses_network_dns_and_mounted_evidence_paths(self):
        with TemporaryDirectory(prefix="catalog evidence ") as directory:
            evidence=Path(directory).resolve()
            fixture=Fixture(evidence,evidence/"app.jar",evidence)
            fixture.proxy="http://127.0.0.1:54321"
            argv=fixture.generator_command("docker","/api/v1/movies?limit=20",20,2,"phase",evidence/"classes")
            java=argv[argv.index("java"):]
            self.assertEqual(java[3:6],["/evidence/classes","CatalogLoad","http://proxy:8080/api/v1/movies?limit=20"])
            self.assertEqual(java[6],"/evidence/phase-expected.json")
            self.assertEqual(java[9],"/evidence/phase.csv")
            self.assertEqual(java[11],"/evidence/phase-seconds.txt")
            self.assertNotIn("54321"," ".join(argv))

    def test_generator_rejects_unknown_placement_before_starting_process(self):
        fixture=Fixture(Path.cwd(),Path("app.jar"),Path.cwd())
        fixture.proxy="http://127.0.0.1:54321"
        with self.assertRaises(ValueError):
            fixture.generator_command("remote","/api/v1/movies",20,2,"phase",Path.cwd()/"classes")

    def test_latency_includes_errors_and_success_percentiles_are_separate(self):
        rows = [dict(index=i, status=200 if i<5 else 503, latency_ms=i+1,
                     dispatch_ms=i/10, valid=1, upstream="api1" if i%2 else "api2") for i in range(20)]
        result = summarize(rows, 20, 2)
        self.assertEqual(result["p95_ms"], 19)
        self.assertEqual(result["success_p95_ms"], 5)
        self.assertEqual(result["status_503_rate"], 0.75)
        self.assertEqual(result["rps"], 10)

    def test_missing_or_duplicate_attempts_cannot_be_reported_as_a_complete_run(self):
        row=dict(index=0,status=200,latency_ms=1,dispatch_ms=0,valid=1,upstream="api1")
        with self.assertRaises(ValueError): summarize([row],2,1)
        with self.assertRaises(ValueError): summarize([row,row],2,1)

    def test_one_fill_does_not_hide_errors_extra_sql_or_single_backend(self):
        measurement=dict(attempts=1000,successes=1000,invalid_responses=0,transport_errors=0,
                         upstreams={"api1":500,"api2":500},p95_ms=101)
        counts=dict(load=1,revision_queries=2000,payload_queries=2)
        result=verdict(measurement,counts,True)
        self.assertTrue(result["one_fill_all_success"])
        self.assertFalse(result["one_total_sql_query"])
        self.assertFalse(result["p95_under_100_ms"])
        measurement["successes"]=999
        self.assertFalse(verdict(measurement,counts,True)["one_fill_all_success"])
        measurement["successes"]=1000; measurement["upstreams"]={"api1":1000}
        self.assertFalse(verdict(measurement,counts,True)["one_fill_all_success"])

    def test_total_sql_includes_other_recorded_statements(self):
        measurement=dict(attempts=1000,successes=1000,invalid_responses=0,transport_errors=0,
                         upstreams={"api1":500,"api2":500},p95_ms=1)
        counts=dict(load=1,revision_queries=0,payload_queries=1,total_statement_calls=6)
        self.assertFalse(verdict(measurement,counts,True)["one_total_sql_query"])

    def test_client_timeout_is_retained_even_if_proxy_completed_or_never_received_it(self):
        client=[dict(index=0,status=0,upstream=""),dict(index=1,status=200,upstream="api2")]
        proxy=[dict(id="phase-0",status=499,upstream="api1"),dict(id="phase-1",status=200,upstream="api2")]
        result=reconcile_proxy(proxy,"phase",2,client)
        self.assertEqual(result["transport_observations"],[dict(index=0,proxy_status=499)])
        result=reconcile_proxy(proxy[1:],"phase",2,client)
        self.assertEqual(result["missing_proxy_requests"],1)

    def test_proxy_reconciliation_rejects_hidden_retries_and_missing_requests(self):
        rows=[dict(id="phase-0",status=200,upstream="10.0.0.1:8080"),dict(id="phase-1",status=503,upstream="10.0.0.2:8080")]
        self.assertEqual(reconcile_proxy(rows,"phase",2)["requests"],2)
        with self.assertRaises(ValueError): reconcile_proxy(rows[:1],"phase",2)
        rows[0]["upstream"]="10.0.0.1:8080, 10.0.0.2:8080"
        with self.assertRaises(ValueError): reconcile_proxy(rows,"phase",2)

    def test_sql_accounting_keeps_revision_payload_and_transaction_work_separate(self):
        result=sql_counts([
            dict(query="SELECT revision FROM catalog_cache_state WHERE id=$1",calls=2000),
            dict(query="SELECT id, title FROM catalog_movies WHERE $1=$2 AND published",calls=1),
            dict(query="SELECT mg.movie_id FROM catalog_movie_genres mg JOIN catalog_genres g ON g.id=mg.genre_id",calls=1),
            dict(query="COMMIT",calls=1)])
        self.assertEqual(result["revision_queries"],2000)
        self.assertEqual(result["payload_queries"],2)
        self.assertEqual(result["other_statement_calls"],1)
        self.assertEqual(result["total_statement_calls"],2003)


if __name__ == "__main__": unittest.main()
