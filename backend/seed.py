import base64
from pathlib import Path

import numpy as np

from engine import J, db, predict, score


def initialize():
    with db() as c:
        c.execute("select pg_advisory_xact_lock(16281)")
        c.execute("create table if not exists migrations(name text primary key)")
        for file in sorted(Path(".").glob("[0-9]*.sql")):
            if not c.execute(
                "select 1 from migrations where name=%s", (file.name,)
            ).fetchone():
                c.execute(file.read_text())
                c.execute("insert into migrations values(%s)", (file.name,))
        if not c.execute("select 1 from models").fetchone():
            seed(c)


def seed(c):
    from sklearn.linear_model import LinearRegression, LogisticRegression
    from sklearn.metrics import r2_score, roc_auc_score
    from xgboost import XGBClassifier

    rng = np.random.default_rng(27)
    cases = [
        (
            "credit-risk",
            "Probability of default",
            ["score", "debt_ratio", "loans"],
            [680, 0.32, 3],
            [62, 0.13, 1.5],
            [-1, 1, 0.4],
        ),
        (
            "customer-churn",
            "Probability of cancellation",
            ["months", "tickets", "monthly_bill"],
            [32, 4, 72],
            [10, 1.3, 18],
            [-1, 1.2, 0.5],
        ),
        (
            "housing-price",
            "Estimated sale price in USD",
            ["area_sqft", "rooms", "age_years"],
            [1800, 5, 32],
            [420, 1.2, 10],
            [1, 0.6, -0.5],
        ),
    ]
    for index, (slug, desc, names, means, std, coef) in enumerate(cases):
        c.execute(
            "insert into models(slug,description,active) values(%s,%s,null)",
            (slug, desc),
        )
        z = rng.normal(size=(1500, 3))
        x = np.round(z * std + means, 3)
        target = z @ coef + np.sin(z[:, 0] * z[:, 1]) + rng.normal(size=len(z)) * 0.65
        regression = index == 2
        y = 350000 + target * 60000 if regression else (target > 0).astype(int)
        ref = x[:500].tolist()
        for v in (1, 2):
            size = 500 * v
            if v == 2 and not regression:
                model = XGBClassifier(
                    n_estimators=40, max_depth=3, n_jobs=1, random_state=27
                ).fit(x[:size], y[:size])
                a = {
                    "kind": "xgboost",
                    "raw": base64.b64encode(model.get_booster().save_raw()).decode(),
                    "features": names,
                }
            else:
                model = (
                    LinearRegression()
                    if regression
                    else LogisticRegression(max_iter=2000)
                ).fit(x[:size], y[:size])
                a = {
                    "kind": "linear" if regression else "logistic",
                    "features": names,
                    "bias": float(np.ravel(model.intercept_)[0]),
                    "weights": model.coef_.flatten().tolist(),
                }
            pred = score(a, x[1000:])
            metrics = (
                {"r2": float(r2_score(y[1000:], pred))}
                if regression
                else {"auc": float(roc_auc_score(y[1000:], pred))}
            )
            c.execute(
                "insert into versions(slug,v,artifact,metrics,baseline) values(%s,%s,%s,%s,%s)",
                (slug, v, J(a), J(metrics), J(ref)),
            )
        c.execute("update models set active=2 where slug=%s", (slug,))
        c.execute("insert into releases(slug,v,actor) values(%s,2,'seed')", (slug,))
        current = x[1000 : 1500 - index * 100].copy()
        if not regression:
            current[:, 1] += std[1] * 0.85
        # Measure actual synthetic inference in small batches.
        for i in range(0, len(current), 10):
            predict(c, slug, 2, a, current[i : i + 10].tolist(), True)


if __name__ == "__main__":
    initialize()
