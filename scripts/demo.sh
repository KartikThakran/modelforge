#!/bin/bash
set -eu
# No public database ports. Each container owns its local, temporary data.
export DATABASE_URL=postgresql:///postgres
export REDIS_URL=redis://127.0.0.1:6379/0
pg_ctlcluster "$(ls /etc/postgresql | head -1)" main start
runuser -u redis -- redis-server --bind 127.0.0.1 --save "" --dir /tmp &
sed -i -e "s/listen 80;/listen ${PORT:-8080};/" \
 -e 's|/usr/share/nginx/html|/var/www/html|' \
 -e 's|http://api:8000|http://127.0.0.1:8000|' \
 -e '/resolver /d' -e 's/login|register/login|register|guest/' \
 -e '1i limit_req_zone $binary_remote_addr zone=demo:10m rate=3r/s;' \
 -e 's/{ proxy_pass/{ limit_req zone=demo burst=18 nodelay; proxy_pass/' /etc/nginx/sites-enabled/default
nginx
runuser -u postgres -- psql -c "DO \$\$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'nobody') THEN CREATE ROLE nobody LOGIN; END IF; END \$\$;" -c "GRANT CREATE ON SCHEMA public TO nobody;"
runuser -u nobody -- python seed.py
runuser -u nobody -- python worker.py &
runuser -u nobody -- uvicorn main:app --host 127.0.0.1 --port 8000 &
wait -n
