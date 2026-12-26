# Disposable Railway preview. Use Compose for persistent storage and monitoring.
FROM node:24-alpine AS ui
WORKDIR /ui
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ .
RUN npm run build

FROM python:3.12-slim
ENV DEBIAN_FRONTEND=noninteractive SANDBOX=1 EVIDENTLY_DO_NOT_TRACK=1 OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 HOME=/tmp
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 postgresql redis-server nginx && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY backend/requirements* ./
RUN pip install --no-cache-dir -r requirements.txt -c requirements.lock && pip check
COPY backend/ .
COPY --from=ui /ui/dist /var/www/html
COPY frontend/nginx.conf /etc/nginx/sites-enabled/default
COPY scripts/demo.sh .
EXPOSE 8080
CMD ["bash","demo.sh"]
