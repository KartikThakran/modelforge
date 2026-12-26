import logging
import os
import time
from threading import Thread

from engine import J, cache, db, predict

logger = logging.getLogger(__name__)


def track():
    from mlflow import MlflowClient

    client = MlflowClient()
    with db() as c:
        for row in c.execute(
            "select slug,v,metrics,artifact->>'kind' as kind from versions where not tracked"
        ).fetchall():
            slug, v = row["slug"], row["v"]
            exp = client.get_experiment_by_name(slug)
            eid = exp.experiment_id if exp else client.create_experiment(slug)
            run = client.create_run(eid, run_name=f"v{v}").info.run_id
            client.log_param(run, "algorithm", row["kind"])
            for name, val in row["metrics"].items():
                client.log_metric(run, name, val)
            client.set_terminated(run)
            c.execute(
                "update versions set tracked=true where slug=%s and v=%s", (slug, v)
            )
            c.commit()


def batch():
    with db() as c:
        job = c.execute(
            "select * from jobs where status='queued' order by id limit 1 for update skip locked"
        ).fetchone()
        if not job:
            return False
        args = job["slug"], job["v"]
        a = c.execute(
            "select artifact from versions where slug=%s and v=%s", args
        ).fetchone()["artifact"]
        try:
            with c.transaction():
                out = predict(c, *args, a, job["inputs"])
                c.execute(
                    "update jobs set result=%s,status='done' where id=%s",
                    (J(out), job["id"]),
                )
        except Exception:
            logger.exception("Batch failed")
            c.execute("update jobs set status='failed' where id=%s", (job["id"],))
    return True


def sync_loop():
    # Remote tracking outages must not stall the batch queue.
    while True:
        try:
            track()
        except Exception:
            logger.exception("Tracking sync failed")
        time.sleep(30)


if __name__ == "__main__":
    if os.getenv("SANDBOX") != "1":
        Thread(target=sync_loop, daemon=True).start()
    while True:
        try:
            cache.setex("worker", 30, "online")
            if not batch():
                cache.blpop("batch", timeout=1)
        except Exception:
            logger.exception("Worker cycle failed")
            time.sleep(2)
