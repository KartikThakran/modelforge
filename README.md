# ModelForge

[![Checks](https://github.com/KartikThakran/modelforge/actions/workflows/ci.yml/badge.svg)](https://github.com/KartikThakran/modelforge/actions/workflows/ci.yml)
[Open the live demo](https://modelforge-production-e26ca425.up.railway.app) · [API explorer](https://modelforge-production-e26ca425.up.railway.app/docs) · [Architecture](docs/architecture.md)

Register a model, promote a version, send predictions and compare incoming data against a reference sample. ModelForge pairs a React console with a FastAPI service and a durable batch worker.

![Workspace overview with measured synthetic predictions](docs/overview.png)

## Try it

On Railway, choose **Enter demo**. The trial deployment is temporary. All visitors share an engineer account and can change the registry and view results. **Use synthetic inputs only.** The public service resets on redeployment and may stop when trial credits expire. Run Compose for separate accounts, persistent data, MLflow and Grafana.

1. In **Playground**, choose `credit-risk`. Run the sample, change the debt ratio, then run another prediction.
2. Switch to **Batch mode** and submit an array of rows. Open **Monitoring** to see the results and cache hits.
3. In **Data drift**, run an analysis on `credit-risk`. The synthetic current window intentionally shifts debt ratios. Compare the feature and output distributions.
4. In **Register model**, download the example JSON, choose a unique name, enter a description and upload the example. Save and deploy v1. Edit the bias in the file, add v2 under **Deployments**, deploy it and roll back. Use **Compare** to inspect supplied metrics.

## Run the full platform locally

Install Docker with Compose v2.24.4 or newer, Git and OpenSSL. Run these commands from a terminal with a POSIX shell.

```sh
git clone https://github.com/KartikThakran/modelforge.git
cd modelforge
./scripts/setup.sh
```

Open [localhost:3080](http://localhost:3080) and create the first administrator. Use a valid email and a password of 12–128 characters. New accounts after that begin as viewers. Administrators can grant engineer access in **Settings**.

Setup generates local secrets in a private, ignored `.env` if it is absent. For custom configuration see [.env.example](.env.example). Use random hex passwords so the connection URLs remain valid. Set WEB_PORT to change the web port. On startup the API migrates PostgreSQL and trains the demos once. The worker syncs experiment metadata every 30 seconds.

| Local endpoint | Purpose |
| --- | --- |
| [Dashboard](http://localhost:3080) | Registry, lifecycle, predictions and reports |
| [Swagger](http://localhost:3080/docs) | Interactive OpenAPI documentation |
| [Health](http://localhost:3080/api/health) | Database, Redis, worker heartbeat and setup state |
| [MLflow](http://localhost:5051) | Experiments and version metrics |
| [Grafana](http://localhost:3081/d/modelforge) | API throughput, errors, latency, cache and resources. Use admin and GRAFANA_PASSWORD from .env |
| [Prometheus](http://localhost:9091/targets) | API scrape health |

Use `docker compose stop` and `docker compose start` to pause and resume. Keep .env and the volumes together. Rebuilding the API does not retrain an existing registry.

## REST example

Log in through Swagger or use the following Python 3 example with HTTPX. Features follow the version's declared order. Credit risk expects score, debt ratio and loan count. Responses include the exact serving version.

```python
from getpass import getpass
import httpx

with httpx.Client(base_url="http://localhost:3080/api/") as client:
    credentials = {"email": input("Email "), "password": getpass()}
    token = client.post("login", json=credentials).raise_for_status().json()["token"]
    client.headers["Authorization"] = "Bearer " + token
    row = [705, 0.25, 2]
    print(client.post("predict/credit-risk", json=row).raise_for_status().json())
    job = client.post("batch/credit-risk", json=[row, row]).raise_for_status().json()
    print(client.get(f"jobs/{job['id']}").raise_for_status().json())
    client.post("logout").raise_for_status()
```

Batch submission returns HTTP 202. Poll the job endpoint until done or failed. For custom models, use linear or logistic JSON with 1–64 named features, matching weights, a bias and 20–1,000 reference rows. Optional evaluation metrics for uploads are user-supplied. Native Python pickle files are unsupported. See [architecture and operating limits](docs/architecture.md) for storage, version selection and failure behavior.

## Demo data

The [seed generator](backend/seed.py) uses seed 27 to create 1,500 synthetic observations per task. Version 1 trains on 500 rows, version 2 on 1,000, and both evaluate on the same remaining 500. A separate inference pass scores 1,200 rows across the three models, with deliberate feature shifts for the classifiers. These are offline examples. Timings depend on the host.

| Task | Metric | v1 | v2 |
| --- | --- | ---: | ---: |
| Credit risk | ROC AUC | 0.919 | 0.936 |
| Customer churn | ROC AUC | 0.939 | 0.945 |
| Housing price | R² | 0.705 | 0.709 |

## Development and checks

The stack uses Python 3.12, FastAPI, psycopg, PostgreSQL 16, Redis 7, NumPy, pandas, scikit-learn, XGBoost CPU, Evidently, MLflow, Prometheus and Grafana. The UI uses React, TypeScript, Vite, Tailwind CSS and Recharts. Exact dependency versions are in [requirements.lock](backend/requirements.lock), [package-lock.json](frontend/package-lock.json) and [compose.yaml](compose.yaml).

After startup, run the API suite and frontend checks with Docker and Node 24.

```sh
docker compose run --rm --no-deps api pytest -q -p no:cacheprovider
(cd frontend && npm ci && npm test && npm run build)
```

API tests create isolated PostgreSQL schemas and use Redis database 15. [GitHub Actions](.github/workflows/ci.yml) also starts a separate stack on port 3089 and runs [the browser lifecycle](scripts/browser.py) on a fresh database. The script captures [setup](docs/setup.png), [mobile](docs/mobile.png) and [drift](docs/drift.png) screenshots. Its setup assertion intentionally requires a new workspace.

[MIT license](LICENSE)
