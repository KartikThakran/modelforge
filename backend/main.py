import hashlib
import json
import logging
import os
import secrets
import time
from contextlib import asynccontextmanager
from typing import Annotated, Literal

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.security import HTTPBearer
from prometheus_client import Counter, generate_latest
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from redis.exceptions import RedisError

from engine import J, cache, db, drift, predict
from seed import initialize


@asynccontextmanager
async def lifespan(app):
    initialize()
    yield


logger = logging.getLogger(__name__)
SANDBOX = os.getenv("SANDBOX") == "1"
app = FastAPI(title="ModelForge", lifespan=lifespan)
requests = Counter("forge_http_requests", "HTTP responses", ["route", "status"])


@app.exception_handler(RequestValidationError)
async def invalid_input(request, exc):
    # Avoid returning sensitive or non-JSON values from invalid requests.
    return JSONResponse(
        status_code=422,
        content={"detail": [{"loc": e["loc"], "msg": e["msg"]} for e in exc.errors()]},
    )


@app.middleware("http")
async def observe(request: Request, call_next):
    start = time.monotonic()
    code = 500
    try:
        response = await call_next(request)
        code = response.status_code
        return response
    finally:
        route = getattr(request.scope.get("route"), "path", "unknown")
        requests.labels(route, str(code)).inc()
        logger.warning(
            json.dumps(
                {
                    "route": route,
                    "status": code,
                    "ms": round((time.monotonic() - start) * 1000, 2),
                }
            )
        )


@app.get("/metrics", include_in_schema=False)
def metrics():
    return Response(generate_latest(), media_type="text/plain; version=0.0.4")


@app.get("/api/health")
def health():
    with db() as c:
        c.execute("select 1")
        return {
            "database": True,
            "sandbox": SANDBOX,
            "redis": cache.ping(),
            "worker": bool(cache.get("worker")),
            "setup": not c.execute("select 1 from users").fetchone(),
        }


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Credentials(Input):
    email: EmailStr
    password: str = Field(min_length=12, max_length=128)


ph = PasswordHasher()


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def require(ok, msg="Not found", code=404):
    if not ok:
        raise HTTPException(code, msg)
    return ok


def session(c, uid):
    token = secrets.token_urlsafe(32)
    c.execute(
        "insert into sessions values(%s,%s,now()+interval '12 hours')",
        (digest(token), uid),
    )
    return {"token": token}


if SANDBOX:

    @app.post("/api/guest")
    def guest():
        with db() as c:
            c.execute("delete from sessions where expires<now()")
            row = c.execute(
                "insert into users(email,password,role) values('guest@example.org','disabled','engineer') on conflict(email) do update set role='engineer' returning id"
            ).fetchone()
            return session(c, row["id"])


@app.post("/api/register", status_code=201)
def register(data: Credentials):
    require(not SANDBOX, "Use guest access", 403)
    with db() as c:
        hashed = ph.hash(data.password)
        c.execute("lock table users in share row exclusive mode")
        role = "viewer" if c.execute("select 1 from users").fetchone() else "admin"
        row = c.execute(
            "insert into users(email,password,role) values(%s,%s,%s) on conflict do nothing returning id",
            (data.email.lower(), hashed, role),
        ).fetchone()
        require(row, "Email already registered", 409)
        return session(c, row["id"])


@app.post("/api/login")
def login(data: Credentials):
    require(not SANDBOX, "Use guest access", 403)
    with db() as c:
        user = c.execute(
            "select * from users where email=%s", (data.email.lower(),)
        ).fetchone()
        try:
            require(user, "Invalid credentials", 401)
            ph.verify(user["password"], data.password)
        except VerifyMismatchError:
            raise HTTPException(401, "Invalid credentials")
        return session(c, user["id"])


def me(auth=Depends(HTTPBearer())):
    with db() as c:
        return require(
            c.execute(
                "select id,email,role from users join sessions on uid=id where token=%s and expires>now()",
                (digest(auth.credentials),),
            ).fetchone(),
            "Sign in again",
            401,
        )


def writer(user=Depends(me)):
    require(user["role"] != "viewer", "Engineer access required", 403)
    return user


def admin(user=Depends(me)):
    require(user["role"] == "admin", "Admin access required", 403)
    return user


@app.post("/api/logout")
def logout(auth=Depends(HTTPBearer())):
    with db() as c:
        c.execute("delete from sessions where token=%s", (digest(auth.credentials),))
    return {"ok": True}


@app.get("/api/users")
def users(user=Depends(admin)):
    with db() as c:
        return c.execute("select id,email,role from users order by id").fetchall()


@app.put("/api/users/{uid}/{role}")
def grant(uid: int, role: Literal["admin", "engineer", "viewer"], user=Depends(admin)):
    require(uid != user["id"], "Cannot change own role", 409)
    with db() as c:
        return require(
            c.execute(
                "update users set role=%s where id=%s returning email,role", (role, uid)
            ).fetchone()
        )


Num = Annotated[float, Field(ge=-1e12, le=1e12, strict=True)]
Row = Annotated[list[Num], Field(min_length=1, max_length=64)]
Rows = Annotated[list[Row], Field(min_length=1, max_length=1000)]
Name = Annotated[str, Field(pattern="^[a-zA-Z][a-zA-Z0-9_]{0,39}$")]


class Artifact(Input):
    kind: Literal["logistic", "linear"]
    features: list[Name] = Field(min_length=1, max_length=64)
    weights: Row
    bias: Num


class Version(Input):
    artifact: Artifact
    metrics: dict[Name, Num] = Field(default_factory=dict, max_length=20)
    baseline: Rows


class Model(Version):
    slug: str = Field(pattern="^[a-z][a-z0-9-]{1,47}$")
    description: str = Field(min_length=1, max_length=180)


def insert(c, slug, data):
    a = data.artifact
    n = len(a.features)
    require(
        len(set(a.features)) == len(a.weights) == n
        and len(data.baseline) >= 20
        and all(len(row) == n for row in data.baseline),
        "Use unique features, matching dimensions and at least 20 baseline rows",
        422,
    )
    last = c.execute(
        "select v,artifact from versions where slug=%s order by v desc limit 1", (slug,)
    ).fetchone()
    if last:
        old = last["artifact"]
        require(
            old["features"] == a.features
            and (old["kind"] == "linear") == (a.kind == "linear"),
            "Incompatible model schema or task",
            409,
        )
    v = last["v"] + 1 if last else 1
    c.execute(
        "insert into versions(slug,v,artifact,metrics,baseline) values(%s,%s,%s,%s,%s)",
        (slug, v, J(a.model_dump()), J(data.metrics), J(data.baseline)),
    )
    return {"slug": slug, "v": v}


@app.post("/api/models", status_code=201)
def create(data: Model, user=Depends(writer)):
    with db() as c:
        require(
            c.execute(
                "insert into models(slug,description) values(%s,%s) on conflict do nothing returning slug",
                (data.slug, data.description),
            ).fetchone(),
            "Name already in use",
            409,
        )
        return insert(c, data.slug, data)


@app.post("/api/models/{slug}/versions", status_code=201)
def version(slug: str, data: Version, user=Depends(writer)):
    with db() as c:
        require(
            c.execute(
                "select slug from models where slug=%s for update", (slug,)
            ).fetchone()
        )
        return insert(c, slug, data)


@app.get("/api/models/{slug}/{v}/export")
def export(slug: str, v: int, user=Depends(writer)):
    with db() as c:
        return require(
            c.execute(
                "select artifact,metrics,baseline from versions where slug=%s and v=%s",
                (slug, v),
            ).fetchone()
        )


@app.post("/api/deploy/{slug}/{target}")
def deploy(slug: str, target: str, user=Depends(writer)):
    with db() as c:
        old = require(
            c.execute(
                "select active from models where slug=%s for update", (slug,)
            ).fetchone()
        )["active"]
        if target == "rollback":
            v = require(
                c.execute(
                    "select previous from releases where slug=%s and previous is not null and previous is distinct from %s order by id desc limit 1",
                    (slug, old),
                ).fetchone(),
                "No earlier deployment",
                409,
            )["previous"]
        elif target == "stop":
            v = None
        else:
            require(
                target.isascii() and target.isdigit() and len(target) < 9,
                "Invalid version",
                422,
            )
            v = int(target)
            require(
                c.execute(
                    "select 1 from versions where slug=%s and v=%s", (slug, v)
                ).fetchone()
            )
        require(old != v, "Already in this state", 409)
        c.execute("update models set active=%s where slug=%s", (v, slug))
        return c.execute(
            "insert into releases(slug,v,previous,actor) values(%s,%s,%s,%s) returning *",
            (slug, v, old, user["email"]),
        ).fetchone()


def active(c, slug, rows):
    row = require(
        c.execute(
            "select v,artifact from models join versions using(slug) where slug=%s and active=v",
            (slug,),
        ).fetchone(),
        "No active deployment",
        409,
    )
    require(
        all(len(x) == len(row["artifact"]["features"]) for x in rows),
        "Feature count mismatch",
        422,
    )
    return row


@app.post("/api/predict/{slug}")
def single(slug: str, row: Row, user=Depends(writer)):
    with db() as c:
        m = active(c, slug, [row])
        return {
            "version": m["v"],
            "prediction": predict(c, slug, m["v"], m["artifact"], [row])[0],
        }


@app.post("/api/batch/{slug}", status_code=202)
def queue(slug: str, rows: Rows, user=Depends(writer)):
    with db() as c:
        m = active(c, slug, rows)
        job = c.execute(
            "insert into jobs(uid,slug,v,inputs) values(%s,%s,%s,%s) returning id,v,status",
            (user["id"], slug, m["v"], J(rows)),
        ).fetchone()
    try:
        cache.lpush("batch", job["id"])
    except RedisError:
        logger.warning("Job persisted. Worker will poll for it.")
    return job


@app.get("/api/jobs/{jid}")
def job(jid: int, user=Depends(me)):
    with db() as c:
        return require(
            c.execute(
                "select id,slug,v,status,result from jobs where id=%s and uid=%s",
                (jid, user["id"]),
            ).fetchone()
        )


@app.post("/api/drift/{slug}")
def analyze(slug: str, user=Depends(writer)):
    with db() as c:
        row = require(
            c.execute(
                "select v,artifact,baseline from models join versions using(slug) where slug=%s and active=v",
                (slug,),
            ).fetchone(),
            "Deploy a version first",
            409,
        )
        rows = c.execute(
            "select inputs from predictions where slug=%s and v=%s order by id desc limit 500",
            (slug, row["v"]),
        ).fetchall()
        require(len(rows) >= 20, "Collect at least 20 predictions first", 409)
        result = drift(row["artifact"], row["baseline"], [r["inputs"] for r in rows])
        return c.execute(
            "insert into reports(slug,v,result) values(%s,%s,%s) returning *",
            (slug, row["v"], J(result)),
        ).fetchone()


@app.get("/api/dashboard")
def dashboard(user=Depends(me)):
    with db() as c:

        def allrows(q):
            return c.execute(q).fetchall()

        return {
            "user": user,
            "health": health(),
            "models": allrows("select * from models order by created,slug"),
            "versions": allrows(
                """select slug,v,metrics,artifact->>'kind' as kind,artifact->'features' as features,baseline->0 as example,tracked,created from versions order by slug,v desc"""
            ),
            "releases": allrows("select * from releases order by id desc limit 100"),
            "reports": allrows("select * from reports order by id desc limit 50"),
            "history": allrows(
                "select id,slug,v,output,cached,ms,demo,created from predictions order by id desc limit 100"
            ),
            "stats": allrows(
                """select slug,v,demo,count(*) as total,avg(ms) as mean,percentile_cont(.95) within group(order by ms) as p95,count(*) filter(where created>now()-interval '1 minute') as rpm,count(*) filter(where cached) as hits from predictions group by slug,v,demo"""
            ),
            "distribution": allrows(
                """select slug,v,width_bucket(output,0,1,20) as bin,count(*) as total from predictions join versions using(slug,v) where artifact->>'kind'!='linear' group by slug,v,bin"""
            ),
        }
