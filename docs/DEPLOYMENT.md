# Deployment

## Development

`docker compose up --build --wait` serves the local build on loopback port 8080. It binds PostgreSQL and the direct FastAPI development port to loopback. It preserves the named PostgreSQL volume across ordinary starts, restarts and stops.

## Production

1. Prepare DNS for your chosen domain and obtain a certificate covering it. Use your certificate provider's renewal procedure, such as an ACME DNS challenge. Keep `fullchain.pem` and `privkey.pem` in a restricted directory outside the repository.
2. Set credentials and `PULSECHAT_DOMAIN`, `PULSECHAT_ORIGIN`, `PULSECHAT_TLS_DIR` in your deployment environment. The origin should match the browser's HTTPS origin exactly. Keep the signing key stable across restarts. For port overrides set `PULSECHAT_HTTP_PORT` and `PULSECHAT_HTTPS_PORT`. For local TLS verification set `PULSECHAT_BIND=127.0.0.1`.
3. Check that the private proxy subnet does not overlap an existing network. If needed set `PULSECHAT_INGRESS_SUBNET` to a free CIDR. Uvicorn trusts forwarded addresses only from that subnet. Nginx replaces incoming forwarded addresses with the direct client address.

```sh
docker compose -f docker-compose.yml -f compose.production.yml config --quiet
docker compose -f docker-compose.yml -f compose.production.yml up --build --wait
docker compose -f docker-compose.yml -f compose.production.yml ps
docker compose -f docker-compose.yml -f compose.production.yml exec backend alembic current --check-heads
```

The overlay removes published backend and PostgreSQL ports. Separate internal networks carry web and database traffic. A dedicated backend bridge provides outbound access to Turnstile Siteverify. Nginx redirects HTTP to HTTPS and forwards WSS on the same host. The TLS site enables HSTS for the host. The readiness probe uses an internal loopback listener. Swagger, OpenAPI and the diagnostics route are unavailable through the production proxy. The backend starts after the database responds and after a successful Alembic upgrade. It runs as a non-root user with one worker and a bounded shutdown timeout.

Set `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` in the backend environment before releasing the safety features on Compose or Railway. Authorize the public hostname in Turnstile and set `TURNSTILE_HOSTNAME` if it differs from the frontend origin hostname. The backend needs outbound HTTPS to `challenges.cloudflare.com`.

Use `docker compose -f docker-compose.yml -f compose.production.yml exec frontend nginx -t` after certificate renewal, then reload Nginx with `nginx -s reload` in the container. Replace certificate files as a complete pair before reloading. Apply image digest updates deliberately and re-run the smoke tests.

Revision `0003_guest_accounts` permits guest users without email or password credentials. A downgrade to `0002_messaging` fails while guest rows exist, protecting their stored conversations. Back up before a rollback.

## Railway

Use a single production environment with three services. Only `web` gets a public HTTPS domain targeting port 8080. Set its `PULSECHAT_BACKEND_HOST` to the private backend hostname to enable the Railway Nginx configuration. Use `/frontend` and `/backend` as the respective GitHub build roots and keep the backend at one replica for native WebSockets. Set its `FRONTEND_ORIGIN` to the exact HTTPS domain, provision its signing key in Railway, and run `alembic upgrade head` before starting Uvicorn on port 8000. Use `/api/v1/health` on both services.

Keep PostgreSQL 17 on the private network with a volume mounted at `/var/lib/postgresql/data` and `PGDATA=/var/lib/postgresql/data/pgdata`. Reference PostgreSQL credentials from the backend service. The public edge terminates TLS and Nginx forwards both REST and `/ws` through the private network.

## Configure PulsePush

Run `python -m app.vapid` from `backend` in a private operator terminal. It prints one configuration line containing a freshly generated P-256 private key. Store the value in the backend secret manager as `VAPID_PRIVATE_KEY`. Set `VAPID_SUBJECT` to a monitored `mailto:` address or the app's HTTPS `/support` URL on its canonical origin. Keep the private key out of source control and shared logs. PulseChat derives the public key, so the frontend needs no VAPID environment variables.

Apply Alembic through `0010_pulse_push` before starting the backend. Serve the frontend and API on the same HTTPS origin. Loopback is suitable for local tests. Allow backend HTTPS egress to `fcm.googleapis.com`, `updates.push.services.mozilla.com` and `web.push.apple.com`. Supported endpoints must match the application's provider rules. No additional paid provider account is required.

Keep the same private key across restarts. Replacing it invalidates existing provider subscriptions. After rotation, users disable and enable notifications again on each device. You can omit both variables to keep Push off while still serving the application. Check registration, background receipt, notification click and logout on each supported production platform before rollout.

## Back up and restore PostgreSQL

Run these commands against the intended Compose project, adding the production `-f` arguments when applicable. Create the host's protected `backups` directory first. Compose copies the binary archive directly across platforms.

```sh
docker compose exec -T db sh -ec 'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /tmp/pulsechat.dump'
docker compose cp db:/tmp/pulsechat.dump ./backups/pulsechat.dump
docker compose exec -T db pg_restore --list /tmp/pulsechat.dump
```

Encrypt backup storage and apply a retention policy. Validate a restore in a fresh database before switching application traffic. Run the following in an isolated test environment, choosing a fresh destination name. The archive can be copied into a different database container for the drill.

```sh
docker compose cp ./backups/pulsechat.dump db:/tmp/pulsechat-restore.dump
docker compose exec -T db sh -ec 'createdb -U "$POSTGRES_USER" pulsechat_restore_validation'
docker compose exec -T db sh -ec 'pg_restore --exit-on-error --single-transaction -U "$POSTGRES_USER" -d pulsechat_restore_validation /tmp/pulsechat-restore.dump'
```

After restoring, check table counts, the Alembic revision, application health and a private messaging scenario against the restored database. Record the restore duration. Back up before migrations and stop services with Compose `stop` to preserve the volume.

## Staff enrollment and beta configuration

1. Use a controlled HTTPS origin, a stable signing key, production Turnstile keys and the configured support inbox in `SUPPORT_EMAIL`. Set `STAFF_TOTP_KEY` to a distinct Fernet key obtained from a trusted secret manager. A Fernet key is a URL-safe base64 representation of 32 random bytes. Keep it separate from database backups. [Fernet documentation](https://cryptography.io/en/latest/fernet/)
2. After Alembic reaches `0007_staff_moderation`, create a normal password account for the operator. In a private interactive terminal, run the following, with the production Compose file arguments if applicable.

```sh
docker compose exec backend python -m app.staff_cli bootstrap EXISTING_USERNAME
```

The CLI prompts for a different staff password, shows enrollment material in the trusted terminal, and confirms a code before writing credentials. Record the seed only in the intended authenticator or approved secret escrow. Wait for a fresh code when signing into `/admin`. Use `add EXISTING_USERNAME --role moderator` to enroll a second operator, `revoke EXISTING_USERNAME` to end current staff access, and `reset EXISTING_USERNAME` to rotate the password and authenticator enrollment. Each CLI intervention produces an audit entry. Keep the host clock synchronized.

3. Verify access with a normal account and both staff roles, verify the public contact links, and check the live Turnstile hostname and WSS before inviting beta users. Set an operator-approved retention period for off-site PostgreSQL backups and test restores in a separate database. Keep a single worker. Legal drafts need operator and legal review before commercial use.
