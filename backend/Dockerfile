FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt requirements.lock ./
RUN pip install --no-cache-dir -r requirements.txt -c requirements.lock && pip check
COPY . .
USER 10001
ENV HOME=/tmp OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 EVIDENTLY_DO_NOT_TRACK=1 MLFLOW_ENABLE_TELEMETRY=false
CMD ["uvicorn","main:app","--host","0.0.0.0","--port","8000"]
