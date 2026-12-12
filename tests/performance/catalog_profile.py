"""Extract and summarize the opt-in Catalog JFR recordings, without changing services."""
import argparse
import collections
from datetime import datetime
import json
import re
from pathlib import Path
from catalog_load import command


def category(stack):
    joined=" ".join(stack)
    for marker,label in [("CatalogRevisionReads","revision"),("com.zaxxer.hikari.pool.HikariPool.getConnection","connection"),
                         ("org.postgresql","postgres"),("io.lettuce","redis"),("ch.qos.logback","logging")]:
        if marker in joined: return label
    return "other"


def summarize_events(events,start,end):
    groups={}
    for event in events:
        if event["end"]<start or event["start"]>end: continue
        key=event["type"]+":"+category(event["stack"])
        group=groups.setdefault(key,dict(events=0,overlap_thread_ms=0,full_event_max_ms=0,stacks=collections.Counter(),threads=collections.Counter(),virtual_events=0))
        group["events"]+=1
        group["overlap_thread_ms"]+=max(0,min(end,event["end"])-max(start,event["start"]))*1000
        group["full_event_max_ms"]=max(group["full_event_max_ms"],(event["end"]-event["start"])*1000)
        group["stacks"][" > ".join(event["stack"])]+=1
        group["threads"][event.get("thread") or "<none>"]+=1
        group["virtual_events"]+=int(event.get("virtual",False))
    for group in groups.values():
        group["top_stacks"]=group.pop("stacks").most_common(8)
        group["top_threads"]=group.pop("threads").most_common(8)
    return dict(wall_seconds=end-start,groups=groups)


def epoch(value): return datetime.fromisoformat(value.replace("Z","+00:00")).timestamp()


def pool_metrics(path):
    return {name:float(value) for name,value in re.findall(r'^(hikaricp_\w+)\{[^}]+\}\s+(\S+)',path.read_text(encoding="utf-8"),re.M)}


def analyze(evidence):
    summary=json.loads((evidence/"summary.json").read_text(encoding="utf-8"))
    metadata=json.loads((evidence/"metadata.json").read_text(encoding="utf-8"))
    if not metadata.get("profile_jfr"): raise ValueError("Run did not enable JFR")
    classes=evidence/"profile-classes"; classes.mkdir(exist_ok=True)
    command(["javac","-d",classes,Path(__file__).with_name("CatalogJfr.java")],log=evidence/"jfr-javac.log")
    report=dict(run=evidence.name,jar_sha256=metadata["jar_sha256"],apis={},scenarios=summary["scenarios"],
                interpretation="Overlapping event durations are clipped to host scenario envelopes; summed thread time is not elapsed latency. Stack categories prioritize revision over nested JDBC; samples are observations, not CPU percentages.")
    for api in ["api1","api2"]:
        recording=evidence/(api+".jfr")
        command(["jfr","summary",recording],log=evidence/(api+"-jfr-summary.txt"))
        output=evidence/(api+"-events.jsonl")
        command(["java","-cp",classes,"CatalogJfr",recording,output],timeout=180)
        events=[]
        with output.open(encoding="utf-8") as source:
            for line in source:
                event=json.loads(line)
                event["start"]=epoch(event["start"]); event["end"]=epoch(event["end"])
                events.append(event)
        first=min(e["start"] for e in events); last=max(e["end"] for e in events)
        if any(e["type"]=="jdk.DataLoss" for e in events): raise ValueError("JFR reported data loss")
        windows={}
        for scenario in summary["scenarios"]:
            window=scenario["profile_window"]; start=window["start_epoch_seconds"]; end=window["end_epoch_seconds"]
            if first>start or last<end: raise ValueError("Recording does not cover "+scenario["name"])
            windows[scenario["name"]]=summarize_events(events,start,end)
            before=pool_metrics(evidence/(scenario["name"]+"-metrics-before-"+api+".prom"))
            after=pool_metrics(evidence/(scenario["name"]+"-metrics-after-"+api+".prom"))
            windows[scenario["name"]]["pool"]=dict(before=before,after=after,
                counter_deltas={key:after[key]-before[key] for key in before if key.endswith(("_count","_sum","_total")) and key in after})
        report["apis"][api]=dict(file_bytes=recording.stat().st_size,event_count=len(events),first_epoch_seconds=first,last_epoch_seconds=last,
                                data_loss_events=0,windows=windows)
    (evidence/"profile-analysis.json").write_text(json.dumps(report,indent=2)+"\n",encoding="utf-8")
    print("Both recordings parsed, cover every window and report no data loss: "+str(evidence/"profile-analysis.json"))


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("evidence",type=Path)
    analyze(parser.parse_args().evidence.resolve(strict=True))
