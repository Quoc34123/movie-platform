import unittest
from catalog_load import summarize, verdict, reconcile_proxy, sql_counts


class MeasurementTests(unittest.TestCase):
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
