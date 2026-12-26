#!/bin/sh
set -eu
umask 077
if [ ! -e .env ]; then
  for key in DB_PASSWORD REDIS_PASSWORD GRAFANA_PASSWORD; do
    echo "$key=$(openssl rand -hex 32)"
  done > .env
fi
docker compose up --build -d --wait --wait-timeout 300
