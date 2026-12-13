# Deployment guide (Render + Neon + Upstash + GitHub Actions)

This is the path the project follows to run in production on free tiers:

| Piece | Service | Notes |
| :---- | :------ | :---- |
| API | [Render](https://render.com) web service, Free instance | `*.onrender.com` subdomain, **auto-deploy off** |
| PostgreSQL | [Neon](https://neon.com) | two roles: the owner (migrations) and `onepiece_app` (the app, no DDL) |
| Redis | [Upstash](https://upstash.com) | `rediss://` (TLS), used by the rate limit |
| CI/CD | GitHub Actions | tests on every Pull Request; on `main`: tests, migrations, then the Render deploy hook |

`main` is production. Nothing reaches production except through `.github/workflows/deploy.yml`:

1. push to `main` (a merged Pull Request);
2. the `CI` workflow runs again (tests, with real PostgreSQL and Redis);
3. `pnpm db:migrate` runs **from GitHub Actions** with the owner's URL (a secret of the `production` environment);
4. only then the Render deploy hook is called.

If the tests or the migration fail, nothing is deployed. The web service only ever holds the **limited** database URL (`DATABASE_URL`, user `onepiece_app`): the owner's credentials never reach Render.

**Placeholders.** Everything between `<` and `>` is a value you must fill in. Never paste real secrets in this file, in issues or in commits.

**Order matters.** Follow the steps in order: the role of step 1 must exist *before* the first migration (the migrations only grant permissions to it if it exists; otherwise they skip the grants with a notice).

---

## 1. Neon: database and roles

1. Create a Neon project (Postgres 17 recommended, the same major version the CI uses) in the **AWS US East (N. Virginia)** region, next to the Render service: every query crosses between the two, so a distant region adds latency to every request. Note the **database name** (`<database>`, `neondb` by default) and the **owner role** Neon creates for you (`<owner>`).
2. In the Neon **SQL Editor** (connected as the owner), create the limited role **with SQL**. Do not create it from the Neon console: roles created there inherit Neon administration privileges, which is exactly what `onepiece_app` must not have.

   ```sql
   CREATE ROLE onepiece_app LOGIN PASSWORD '<password>';
   GRANT CONNECT ON DATABASE <database> TO onepiece_app;
   GRANT USAGE ON SCHEMA public TO onepiece_app;
   ```

   Use a long random password (for example `node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"`). This is `docker/postgres/init.sql` adapted to Neon: same role name, your database name and your own password instead of the development one.
3. Build the two connection strings from Neon's **Connection details**. Use the **direct** (not pooled) host for both, and end both with `?sslmode=verify-full`:

   ```text
   DATABASE_MIGRATION_URL=postgres://<owner>:<owner-password>@<host>/<database>?sslmode=verify-full
   DATABASE_URL=postgres://onepiece_app:<password>@<host>/<database>?sslmode=verify-full
   ```

   - **`verify-full`, not `require`.** With the installed `pg` (8.x), `sslmode=require` already means "TLS with certificate and host name verification" (Neon's certificates are valid), but it prints a security warning at startup because `pg` 9 will change its meaning. `verify-full` is what really happens and prints nothing. **Never** use `sslmode=no-verify` or `rejectUnauthorized: false`.
   - **Direct host, not the `-pooler` one.** The app already has its own pool (10 connections). The pooled endpoint goes through PgBouncer in transaction mode, and `pg` sends `statement_timeout` as a startup parameter, which a PgBouncer may refuse. This was **not verified** against Neon; use the pooled host only after testing that the app starts and `/health` answers with it.
   - Neon Free **suspends the compute** when idle. The first connection after that can take a few seconds; the pool waits up to 10 s (`connectionTimeoutMillis`) before failing.

## 2. First migration and seed (from your machine)

Run these once, from your computer, with the **owner's** URL. Your shell is fish, so use `env` to set the variable for one command only (the value never goes into your environment or into a file):

```fish
env DATABASE_MIGRATION_URL='postgres://<owner>:<owner-password>@<host>/<database>?sslmode=verify-full' pnpm db:migrate
env DATABASE_MIGRATION_URL='postgres://<owner>:<owner-password>@<host>/<database>?sslmode=verify-full' pnpm db:seed
```

(Both commands print what they do. Typing the URL leaves it in your shell history: clear that entry afterwards, or paste it from a password manager.)

Verify that the limited role really cannot change the schema. **Do not use the Neon SQL Editor for this**: it connects as the owner, which *can* create tables, so the test would prove nothing. Connect as `onepiece_app` from your terminal with its `DATABASE_URL` (fish; `read -s` keeps the URL out of the history):

```fish
read -s -x APP_URL
node -e "const pg=require('pg'); const c=new pg.Client(process.env.APP_URL); c.connect().then(()=>c.query('SELECT current_user')).then(r=>{console.log('Connected as:',r.rows[0].current_user); return c.query('CREATE TABLE should_fail (id int)')}).then(()=>console.log('WRONG: the table was created'),e=>console.log(e.code==='42501'?'OK: permission denied':'Other error: '+e.code)).finally(()=>c.end())"
set -e APP_URL
```

Expected: `Connected as: onepiece_app` and then `OK: permission denied`.

If `CREATE TABLE` **succeeds** (an old Postgres where everybody may create in `public`), drop the table and run, as the owner: `REVOKE CREATE ON SCHEMA public FROM PUBLIC;`.

Later migrations are applied by the deploy workflow, never by hand.

## 3. Upstash: Redis

1. Create a Redis database (Free) in the **AWS us-east-1 (N. Virginia)** region, next to the Render service (every rate-limited request makes one Redis call).
2. Copy the **`rediss://`** URL (TLS): `rediss://default:<password>@<host>:6379`. That is `REDIS_URL`. The client turns TLS on by itself from the `rediss://` scheme and verifies the certificate; no other setting is needed.
3. If Redis is unreachable the app keeps working with an in-memory rate limit (`/health` shows `"rateLimit": "memory"`); see step 8.

## 4. Render: the web service

1. In Render, **New > Blueprint** and pick this repository. Render reads `render.yaml`: one free web service in the `virginia` region (Render has no South America region; Virginia is the closest), `main` branch, health check on `/health`, and **auto-deploy off**.
2. Render asks for the variables marked `sync: false`. Fill them in (secrets are only ever typed in the dashboard):

   | Variable | Value |
   | :------- | :---- |
   | `DATABASE_URL` | the **limited** URL of step 1 (`onepiece_app`) |
   | `REDIS_URL` | the `rediss://` URL of step 3 |
   | `TRUST_PROXY` | **leave it empty for now** (step 7 measures it) |
   | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | from your GitHub OAuth App (step 6) |
   | `GITHUB_CALLBACK_URL` | `https://<service>.onrender.com/auth/github/callback` |
   | `APP_ORIGIN` | `https://<service>.onrender.com` (no trailing slash; must be `https://` in production or the server refuses to start) |
   | `ADMIN_GITHUB_IDS` | your numeric GitHub id (comma separated for several) |
   | `API_KEY_PEPPER` | a random secret of at least 32 characters (`node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`). Changing it later invalidates every API key |
   | `CLOUDINARY_URL` | `cloudinary://<key>:<secret>@<cloud>` |

   `NODE_ENV=production` and `PUPPETEER_SKIP_DOWNLOAD=true` are already in `render.yaml`. **Do not add `DATABASE_MIGRATION_URL`** to Render: the server warns at startup if it finds it.
   `sync: false` values are asked for only when the service is created; to change one later (or to add a variable) use the service's **Environment** page.
3. Render's **Node version**: the repository has a `.node-version` (`22`), which Render reads. Without it a new service gets Render's current default.
4. Copy the **deploy hook**: service **Settings > Deploy > Deploy Hook**. It is a secret (anyone with it can trigger a deploy): do not paste it anywhere except step 5. If it leaks, press **Regenerate hook** there and update the GitHub secret.
5. The first deploy: Render may start one when the Blueprint creates the service. After that, deploys happen only through the workflow (step 5). Check the logs of the first boot: with a good configuration you should see only the warning about `TRUST_PROXY`.

   At startup in production the server **refuses to start** (and says which variable) if `DATABASE_URL` is missing, or if login is enabled and `APP_ORIGIN` does not start with `https://`. It only **warns** about a missing `REDIS_URL` or `TRUST_PROXY`, or about `DATABASE_MIGRATION_URL` being present. The messages name variables, never values.

## 5. GitHub: environment, secrets and branch protection

1. Repository **Settings > Environments > New environment**, named exactly `production`. Under **Deployment branches and tags** select **Selected branches and tags** and add `main`.
2. In that environment add two **environment secrets** (not repository secrets):
   - `DATABASE_MIGRATION_URL`: the **owner's** URL of step 1 (with `?sslmode=verify-full`).
   - `RENDER_DEPLOY_HOOK_URL`: the deploy hook of step 4.

   The workflow stops with a clear message if either is missing, and it never prints them.
3. Protect `main` (**Settings > Branches > Add branch ruleset** or classic rule): require a **Pull Request** before merging and require the **status check** of the CI (`test`, from the `CI` workflow; it appears in the list after the first Pull Request has run it). Optionally require branches to be up to date.
4. Work always happens on a `feat/`, `fix/`, `docs/` or `chore/` branch (see `.agent/rules/06-ramas.md`).

The workflow asks Render to deploy the **exact commit** that was tested (`ref=<sha>` on the hook), and runs one deploy at a time without cancelling one that is already running.

## 6. GitHub OAuth App: production callback

1. GitHub **Settings > Developer settings > OAuth Apps**, your app. Add `https://<service>.onrender.com/auth/github/callback` as another redirect URI (an OAuth App can have several: keep the local one for development).
2. Keep **wildcard matching off** for each URI unless you need it: with it on, GitHub may send the authorization code to any URL under the registered one.
3. The value must be identical to `GITHUB_CALLBACK_URL` in Render (step 4). No scopes are requested.
4. Log in at `https://<service>.onrender.com/account`, create an API key and keep it: step 7 needs the key of an admin (your GitHub id must be in `ADMIN_GITHUB_IDS`).

## 7. Measure `TRUST_PROXY`

Render sits in front of the app, so `req.ip` is the proxy's address until `TRUST_PROXY` is set to the **exact number of proxies**. A number that is too high lets anyone fake their IP with `X-Forwarded-For` and skip the rate limit; too low, and every visitor shares one IP. Render does not document the number, so measure it:

1. In Render's **Environment** page add `DEBUG_IP=1` (exactly `1`; any other value keeps the route off) and save; the service restarts. This turns on a temporary route, `GET /debug/ip`, that answers only an **admin** API key (`401` without a key, `403` with a non-admin one) and is **not** in the OpenAPI document.
2. Ask it from your computer, with your admin key in a shell variable (`read --silent KEY` in fish keeps it out of the history; remove it afterwards with `set --erase KEY`):

   ```fish
   curl -s -H "x-api-key: $KEY" https://<service>.onrender.com/debug/ip
   ```

   The answer has five fields: `ip` (what Express uses, and what the rate limit counts), `ips`, `remoteAddress` (the machine that opened the TCP connection to the app, i.e. Render's last proxy), `xForwardedFor` (the raw header) and `trustProxy` (the configured value, `false` while it is empty).
3. Find your real public IP with any "what is my IP" service (`curl -s https://api.ipify.org`).
4. **Count the proxies.** Read the chain from the right: `remoteAddress` is proxy number 1, then the entries of `xForwardedFor` from the right. Your real IP is the first entry that is not a proxy. The number of proxies is how many addresses are **to the right of your IP**, counting `remoteAddress`.

   | `xForwardedFor` | `remoteAddress` | Your IP is... | `TRUST_PROXY` |
   | :-------------- | :-------------- | :------------ | :------------ |
   | `<your-ip>` | `<proxy-a>` | the only entry | `1` |
   | `<your-ip>, <proxy-a>` | `<proxy-b>` | the first entry | `2` |

5. Set `TRUST_PROXY` to that number in Render and save. Ask `/debug/ip` again: `ip` must now be **your real IP**, and `trustProxy` the number.
6. **Prove it cannot be faked.** Send a forged header:

   ```fish
   curl -s -H "x-api-key: $KEY" -H "X-Forwarded-For: 9.9.9.9" https://<service>.onrender.com/debug/ip
   ```

   `xForwardedFor` will show `9.9.9.9, <your-ip>, ...` (Render adds to what the client sends), but `ip` must **still be your real IP**. If `ip` becomes `9.9.9.9`, the number is too high: lower it.
7. When done, **remove `DEBUG_IP`** (empty or delete it) and save. The route disappears (plain `404`); the code stays but is inert. Keep `TRUST_PROXY`.

### Measured value (2026-12-13): `TRUST_PROXY=3`

The chain seen from the app, from the server outwards:

| Hop | Address seen | What it is |
|---|---|---|
| 1 | `remoteAddress` = `::1` | a local proxy inside the service |
| 2 | last entry of `X-Forwarded-For` (`10.x.x.x`) | Render's internal load balancer |
| 3 | next entry (a Cloudflare address, e.g. `162.158.x.x`) | Cloudflare, in front of Render |
| — | the entry before those | **the client** |

With `3`, `ip` was the real client IP both with and without a fake `X-Forwarded-For` (the fake value lands to the left of the real one and is ignored).

Render does not document this chain, so it can change. Re-measure (this whole step, with `DEBUG_IP=1` only for the test) after any Render infrastructure notice, or if the rate limit behaves oddly:
- everybody hitting `429` together → there are now **more** hops than 3 (clients share one IP): raise it;
- `ip` following a fake `X-Forwarded-For` → there are now **fewer** hops (spoofable): lower it, at once.

## 8. Final checks

- `GET https://<service>.onrender.com/health` returns `{"status":"ok","database":"postgres","rateLimit":"redis", ...}`. `"database":"json"` means `DATABASE_URL` is not reaching the app; `"rateLimit":"memory"` means Redis is not connected (check `REDIS_URL`; the app still works).
- **Login:** `/account` > log in with GitHub > you see your account. Create an API key, use it (`x-api-key` header) on `/api/v1/chapters`, then **revoke** it and check that it now answers `401`.
- `/docs` loads Swagger UI and `/openapi.json` answers.
- **Rate limit:** send more than 30 anonymous requests in a minute to `/api/v1/chapters` (for example with a short shell loop); the extra ones answer `429` with `Retry-After`.
- A push to `main` (merged Pull Request) shows the `Deploy` workflow: `test`, then `deploy` (migrations, then the hook). In Render, **Events** shows the deploy it triggered.

**Cold starts.** A Render Free web service sleeps after about 15 minutes without traffic; the first request afterwards can take around a minute while it starts (and a sleeping Neon database adds a few seconds more). That is expected on free tiers. Health checks and the first user request during that minute may time out.

**Shutdown.** On every deploy Render sends `SIGTERM`: the server stops accepting connections, waits up to 10 s for the requests in flight, closes the PostgreSQL pool and the Redis client, and exits with code 0.

## Troubleshooting

| Symptom | Likely cause |
| :------ | :----------- |
| The service exits at boot with `Production config error: ...` | The variable named in the message is missing or wrong (`APP_ORIGIN` must be `https://`; `DATABASE_URL` is required) |
| `SECURITY WARNING: The SSL modes 'prefer', 'require'...` in the logs | A URL still ends with `sslmode=require`: change it to `verify-full` |
| `/health` answers `503` right after a long idle period | The Neon compute is waking up; retry in a few seconds |
| The `deploy` job fails with `The secret ... is not set` | The secret is missing in the `production` **environment** (repository secrets are not read by that job) |
| Migration job fails with `permission denied` | `DATABASE_MIGRATION_URL` is the app's URL instead of the owner's |
| Everybody gets `429` together | `TRUST_PROXY` is empty behind Render: every client looks like the proxy (step 7) |
| `curl: (22) ... 404` on the deploy hook | The hook was regenerated or copied wrong: update `RENDER_DEPLOY_HOOK_URL` |
