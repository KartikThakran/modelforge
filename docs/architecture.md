# Architecture and operating guide

## Request flow

```mermaid
flowchart LR
  Browser --> Nginx
  Nginx --> React[React static bundle]
  Nginx --> API[FastAPI]
  API --> DB[(PostgreSQL)]
  API --> Redis[(Redis)]
  Redis --> Worker
  Worker --> DB
  Worker --> MLflow
  Prometheus --> API
  Grafana --> Prometheus
```

Nginx serves the Vite bundle and proxies same-origin API and Swagger requests. Only the web UI and observability tools bind host ports, all on loopback. Docker Compose uses separate named volumes for PostgreSQL, Redis, MLflow, Grafana and Prometheus. MLflow stores experiment metadata in its own SQLite database.

### Identity and data access

The API serializes the first registration in PostgreSQL. The first local user is an administrator. All later accounts are viewers until an admin grants another role in Settings. Viewers can inspect dashboard summaries, example inputs, prediction outputs, drift and release history. Engineers can export artifacts and baselines, register versions, deploy, serve and compute reports. Only administrators can list members and grant roles. No account can demote itself.

Passwords use Argon2. A random bearer session lasts 12 hours. The API stores its digest and the browser holds the token in tab session storage. Sign out revokes it. The API resolves the role on each request. Nginx limits repeated authentication requests. This is one shared workspace. Never use sensitive data in the demo.

### Registry and inference

The API applies numbered SQL migrations under an advisory lock. On first boot the seed module generates synthetic data and fits six models. Model versions are immutable through the API. PostgreSQL JSONB holds the model, metric values and reference rows together. No external object store is needed. All versions of a model must agree on feature names, order and regression versus classification. Deploy and rollback lock the model row, change one active version pointer and append a release in the same transaction. A rollback selects the most recent different previously active version. An in-flight request may finish on its original version.

For a linear model the API computes the dot product of inputs and weights plus bias. For logistic classification it applies the sigmoid to that score. Only internally trained XGBoost models use native serialized boosters. User imports accept only the bounded JSON schema shown in Swagger. The backend never imports user Python or pickle files. The model export includes reference rows. Downloaded XGBoost demo versions are for inspection and backup, not reimport through the weights form.

Redis caches predictions for 60 seconds by model, version and input digest. A batch accepts 1 to 1,000 numeric rows. PostgreSQL persists the selected version and job before the Redis wake-up. The worker also polls SQL. It uses row locking with SKIP LOCKED, then writes predictions and the result in one transaction. Interrupted work can be retried. A handled scoring failure marks the job failed. This does not guarantee exactly-once computation.

### Observability

The dashboard reads SQL aggregates on navigation from sign-in, after changes and on manual refresh. History shows the 100 latest rows. Serving metrics include per-row time, cache hits and rows in the previous minute. Batch time is amortized across inputs. Timing covers scoring and cache work, excluding HTTP and SQL writes. Seed runs bypass Redis. Synthetic results are tagged and counted separately. The histogram groups classifier probabilities in five-point bins.

Prometheus scrapes the API every five seconds. Grafana shows HTTP traffic, error percentage, inference latency, API process memory and CPU, and online cache hits. These counters exclude the separate batch worker and seed traffic from online inference metrics. Empty time series can mean no recent requests. The worker syncs model metrics and algorithm names to MLflow periodically. Retries after a partial MLflow failure can create duplicate runs.

A drift report uses 20–500 recent inputs from the active version, including any synthetic rows, and recomputes predictions on the stored reference and recent windows. Evidently supplies its drifted-column count. Per-feature two-sample KS tests flag unadjusted p-values below 0.05. The tests can disagree. These are screening signals, not proof of performance loss.

## Deployment

For the full stack use the root setup script on a private Docker host. Back up the database and tracking volumes, preserve .env separately, and verify restores before upgrades. Access the web UI over a private connection or authenticated TLS reverse proxy. Keep the monitoring ports private. Provision the first administrator before enabling access.

The root Dockerfile builds a separate disposable Railway preview. It runs Nginx, PostgreSQL, Redis, FastAPI and a batch worker in a single container. The public service uses PORT (default 8080), with /api/health as the readiness path. It disables credential registration and login. The Enter demo button creates a new session for a shared, non-admin guest. Anyone with that session can change the shared registry. A new container starts with new demo state. MLflow sync and the Prometheus/Grafana stack are omitted here. Do not attach production data or credentials.

## Operational limits

This is a single-workspace reference implementation. It has no high availability, per-tenant isolation, autoscaling, email verification or account recovery. SQL history grows until an operator archives it. Limit uploads and traffic, add retention and access policies, split storage for large artifacts, and test your failure and load envelope before using it for business workloads. Sample data and scores are for software tests only.
