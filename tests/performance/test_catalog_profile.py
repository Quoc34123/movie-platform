import unittest
from catalog_profile import summarize_events


class ProfileTests(unittest.TestCase):
    def test_waits_overlap_window_and_sum_thread_time_separately_from_wall_time(self):
        events=[dict(type="jdk.JavaMonitorWait",start=9,end=12,stack=["com.movieplatform.catalog.internal.CatalogRevisionReads.read"],thread="request-1"),
                dict(type="jdk.JavaMonitorWait",start=11,end=15,stack=["com.movieplatform.catalog.internal.CatalogRevisionReads.read"],thread="request-2"),
                dict(type="jdk.JavaMonitorWait",start=1,end=5,stack=[],thread="old"),
                dict(type="jdk.ExecutionSample",start=11,end=11,stack=["org.postgresql.core.QueryExecutorImpl.execute"],thread="request-3")]
        result=summarize_events(events,10,13)
        self.assertEqual(result["wall_seconds"],3)
        group=result["groups"]["jdk.JavaMonitorWait:revision"]
        self.assertEqual(group["events"],2)
        self.assertEqual(group["overlap_thread_ms"],4000)
        self.assertEqual(group["full_event_max_ms"],4000)
        self.assertEqual(result["groups"]["jdk.ExecutionSample:postgres"]["events"],1)


if __name__=="__main__": unittest.main()
