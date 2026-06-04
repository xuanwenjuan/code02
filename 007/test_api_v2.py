import urllib.request
import json

base = "http://localhost:8001/api"

print("=== 1. Health Check ===")
with urllib.request.urlopen("http://localhost:8001/health") as r:
    print(json.loads(r.read().decode()))

print()
print("=== 2. Generate Data ===")
req = urllib.request.Request(
    base + "/anomaly/generate",
    data=json.dumps({"num_points": 5000, "num_dimensions": 5, "anomaly_count": 3, "anomaly_length": 50, "seed": 42}).encode(),
    headers={"Content-Type": "application/json"}
)
with urllib.request.urlopen(req) as r:
    gen_result = json.loads(r.read().decode())
    print("Success:", gen_result["success"])
    print("Num points:", gen_result["num_points"])
    print("Num dimensions:", gen_result["num_dimensions"])
    print("Anomaly regions:", len(gen_result["anomaly_regions"]))
    for ar in gen_result["anomaly_regions"]:
        s = ar["start"]
        e = ar["end"]
        t = ar["type"]
        d = ar["dimensions"]
        print("  Region: %d-%d, type=%s, dims=%s" % (s, e, t, d))

print()
print("=== 3. Detect Anomalies ===")
ts_data = gen_result["data"]["metric_1"]
req = urllib.request.Request(
    base + "/anomaly/detect",
    data=json.dumps({"data": ts_data, "window_size": 50, "top_k": 5}).encode(),
    headers={"Content-Type": "application/json"}
)
with urllib.request.urlopen(req, timeout=120) as r:
    det_result = json.loads(r.read().decode())
    print("Success:", det_result["success"])
    print("Threshold:", det_result["threshold"])
    print("Anomalies found:", len(det_result["anomalies"]))
    for a in det_result["anomalies"]:
        idx = a["index"]
        mpv = a["matrix_profile_value"]
        zs = a["z_score"]
        print("  Index=%d, MP_val=%.4f, Z=%.4f" % (idx, mpv, zs))

print()
print("=== 4. Find Similar Patterns ===")
anomaly_region = gen_result["anomaly_regions"][0]
req = urllib.request.Request(
    base + "/patterns/similar",
    data=json.dumps({"data": ts_data, "anomaly_start": anomaly_region["start"], "anomaly_end": anomaly_region["end"], "top_k": 3}).encode(),
    headers={"Content-Type": "application/json"}
)
with urllib.request.urlopen(req, timeout=120) as r:
    pat_result = json.loads(r.read().decode())
    print("Success:", pat_result["success"])
    print("Similar patterns:", len(pat_result["similar_patterns"]))
    for p in pat_result["similar_patterns"]:
        si = p["start_index"]
        ei = p["end_index"]
        dist = p["distance"]
        sim = p["similarity"]
        print("  Range=%d-%d, dist=%.4f, sim=%.4f" % (si, ei, dist, sim))

print()
print("=== 5. Root Cause Analysis ===")
multi_dim = gen_result["data"]
req = urllib.request.Request(
    base + "/root-cause/analyze",
    data=json.dumps({"multi_dim_data": multi_dim, "anomaly_start": anomaly_region["start"], "anomaly_end": anomaly_region["end"], "top_k": 3}).encode(),
    headers={"Content-Type": "application/json"}
)
with urllib.request.urlopen(req, timeout=120) as r:
    rc_result = json.loads(r.read().decode())
    print("Success:", rc_result["success"])
    print("Method:", rc_result["analysis_method"])
    print("Top 3 root causes:")
    for rc in rc_result["root_causes"]:
        dim = rc["dimension"]
        score = rc["difference_score"]
        ks = rc["ks_statistic"]
        eff = rc["effect_size"]
        print("  %s: score=%.4f, KS=%.4f, effect=%.4f" % (dim, score, ks, eff))

print()
print("=== 6. Propagation Analysis (NEW) ===")
anomalies_for_propagation = [
    {
        "index": ar["start"],
        "dimension": ar["dimensions"][0] if isinstance(ar.get("dimensions"), list) and len(ar.get("dimensions")) > 0 else "metric_1",
        "z_score": ar.get("intensity", 3.0),
        "start": ar["start"],
        "end": ar["end"],
    }
    for ar in gen_result["anomaly_regions"]
]

req = urllib.request.Request(
    base + "/propagation/analyze",
    data=json.dumps({
        "multi_dim_data": multi_dim,
        "anomaly_regions": anomalies_for_propagation,
        "max_lag": 50,
        "correlation_threshold": 0.3,
        "granger_threshold": 0.3
    }).encode(),
    headers={"Content-Type": "application/json"}
)
with urllib.request.urlopen(req, timeout=180) as r:
    prop_result = json.loads(r.read().decode())
    print("Success:", prop_result["success"])
    print("Nodes found:", len(prop_result["nodes"]))
    print("Edges found:", len(prop_result["edges"]))
    print("Paths found:", len(prop_result["propagation_paths"]))
    print()
    print("Nodes:")
    for n in prop_result["nodes"]:
        print("  %s: type=%s, score=%.4f, out=%d, in=%d" % (n["name"], n["category"], n["score"], n["out_degree"], n["in_degree"]))
    print()
    print("Top 5 Edges:")
    for e in prop_result["edges"][:5]:
        src = e["from"]
        tgt = e["to"]
        w = e["weight"]
        d = e["delay_samples"]
        print("  %s -> %s: weight=%.4f, delay=%d" % (src, tgt, w, d))
    print()
    if prop_result["propagation_paths"]:
        print("Top 3 Propagation Paths:")
        for p in prop_result["propagation_paths"][:3]:
            path = " -> ".join(p["path"])
            print("  %s (len=%d, delay=%d, score=%.4f)" % (path, p["length"], p["total_delay"], p["score"]))
    print()
    if prop_result["summary"].get("strongest_propagation"):
        sp = prop_result["summary"]["strongest_propagation"]
        print("Strongest propagation: %s -> %s (weight=%.4f, delay=%d)" % (sp["from"], sp["to"], sp["weight"], sp["delay_samples"]))
    print()
    print("Processing time: %.2f ms" % prop_result["processing_time_ms"])

print()
print("=== 7. Cross-Correlation Analysis (NEW) ===")
req = urllib.request.Request(
    base + "/propagation/cross-correlation",
    data=json.dumps({
        "series1": multi_dim["metric_1"],
        "series2": multi_dim["metric_2"],
        "max_lag": 50
    }).encode(),
    headers={"Content-Type": "application/json"}
)
with urllib.request.urlopen(req, timeout=60) as r:
    cc_result = json.loads(r.read().decode())
    print("Success:", cc_result["success"])
    print("Best lag:", cc_result["best_lag"])
    print("Max correlation:", cc_result["max_correlation"])
    print("Direction:", cc_result["direction"])
    print("Delay samples:", cc_result["delay_samples"])
    print("Confidence:", cc_result["confidence"])
    print("Positive max: lag=%d, corr=%.4f" % (cc_result["positive_max"]["lag"], cc_result["positive_max"]["value"]))
    print("Negative max: lag=%d, corr=%.4f" % (cc_result["negative_max"]["lag"], cc_result["negative_max"]["value"]))

print()
print("=== ALL API TESTS PASSED ===")
print()
print("System Features Summary:")
print("  1. Matrix Profile Anomaly Detection")
print("  2. Similar Pattern Matching")
print("  3. Root Cause Analysis (Top 3 dimensions)")
print("  4. Propagation Graph Analysis (NEW)")
print("  5. Cross-Correlation with Lag Detection (NEW)")
print()
print("Back-end: http://localhost:8001")
print("Front-end: http://localhost:3000")
