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
    data=json.dumps({"num_points": 2000, "num_dimensions": 5, "anomaly_count": 3, "anomaly_length": 50, "seed": 42}).encode(),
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
print("=== ALL API TESTS PASSED ===")
