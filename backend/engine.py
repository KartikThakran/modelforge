import base64
import hashlib
import json
import os
import time
from functools import lru_cache

import numpy as np
import psycopg
import redis
from prometheus_client import Counter, Histogram
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb as J
from scipy.special import expit

cache = redis.Redis.from_url(
    os.environ["REDIS_URL"], socket_timeout=3, decode_responses=True
)


def db():
    return psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row)


latency = Histogram(
    "forge_inference_seconds",
    "Inference and cache lookup",
    ["model"],
    buckets=(0.0001, 0.0005, 0.001, 0.002, 0.005, 0.01, 0.05, 0.1, 1),
)
hits = Counter("forge_cache_hits", "Cached predictions")


@lru_cache(maxsize=8)
def booster(raw):
    from xgboost import XGBClassifier

    model = XGBClassifier(n_jobs=1)
    model.load_model(bytearray(base64.b64decode(raw)))
    return model


def score(a, x):
    if a["kind"] == "xgboost":
        return booster(a["raw"]).predict_proba(x)[:, 1]
    z = x @ np.array(a["weights"]) + a["bias"]
    return expit(z) if a["kind"] == "logistic" else z


def predict(c, slug, v, a, rows, demo=False):
    start = time.perf_counter()
    keys = [
        "mf:"
        + slug
        + ":"
        + str(v)
        + ":"
        + hashlib.sha256(json.dumps(row).encode()).hexdigest()
        for row in rows
    ]
    values = cache.mget(keys) if not demo else [None] * len(rows)
    missing = [i for i, val in enumerate(values) if val is None]
    results = [float(x) if x else None for x in values]
    if missing:
        outputs = score(a, np.asarray([rows[i] for i in missing], dtype=float))
        if not np.isfinite(outputs).all():
            raise ValueError("Invalid output")
        pipe = cache.pipeline()
        for i, val in zip(missing, outputs):
            results[i] = float(val)
            if not demo:
                pipe.setex(keys[i], 60, float(val))
        if not demo:
            pipe.execute()
    elapsed = time.perf_counter() - start
    if not demo:
        latency.labels(slug).observe(elapsed)
        hits.inc(len(rows) - len(missing))
    with c.cursor() as cur:
        cur.executemany(
            "insert into predictions(slug,v,inputs,output,ms,cached,demo) values(%s,%s,%s,%s,%s,%s,%s)",
            [
                (slug, v, J(r), out, elapsed * 1000 / len(rows), old is not None, demo)
                for r, out, old in zip(rows, results, values)
            ],
        )
    return results


def drift(a, ref, rows):
    import pandas as pd
    from evidently import Report
    from evidently.presets import DataDriftPreset
    from scipy.stats import ks_2samp

    def frame(data):
        df = pd.DataFrame(data, columns=a["features"], dtype=float)
        df["__output"] = score(a, df.to_numpy())
        return df

    before, after = frame(ref), frame(rows)
    report = Report([DataDriftPreset()]).run(reference_data=before, current_data=after)
    metrics = report.dict()["metrics"]
    return {
        "n": len(rows),
        "reference": len(ref),
        "evidently": [
            {"name": m["metric_name"], "value": m["value"]}
            for m in metrics
            if "DriftedColumnsCount" in m["metric_name"]
        ],
        "columns": [
            {
                "feature": k,
                "p": float(ks_2samp(before[k], after[k]).pvalue),
                "before": float(before[k].mean()),
                "after": float(after[k].mean()),
            }
            for k in before
        ],
    }
