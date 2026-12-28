# Dev database on the Hostinger VPS

The Dev app server is the Hostinger KVM. The database it talks to used to be
the hosted Supabase project `uflwuiniccqvevcafhad`. That is **not** Hostinger
Postgres — Hostinger KVM is only the VM.

The web app and Nest backend use Supabase Auth, PostgREST, Storage, and Edge
Functions. Standing up a bare `postgres` container is not enough.

## What we install

Official self-hosted Supabase (Docker) in `/opt/topsqill/supabase-project`:

- Postgres 17
- GoTrue (login / signup)
- PostgREST (`/rest/v1`)
- Storage, Realtime, Edge Functions
- Envoy API gateway on `127.0.0.1:8000`

Host Caddy on port 80 sends `/auth/v1`, `/rest`, `/storage`, `/functions`,
`/realtime` to that gateway, and everything else (including `/auth`) to the app.

Studio stays on the VPS loopback only: `http://127.0.0.1:8000`.

## One-time install

On the VPS, as root:

```bash
cd /opt/topsqill/topsqill-itsm-12
sudo PUBLIC_URL=http://YOUR_VPS_IP bash deploy/vps/selfhost-db.sh
```

This generates new API keys, writes them into the app `.env`, and keeps a copy
of the previous hosted keys in `.env.cloud-supabase.bak`.

## Copy the existing Dev schema and data

Git `supabase/migrations` are incremental. They do **not** contain the baseline
tables (`user_profiles`, `organizations`, forms, …). Those live in the hosted
project.

1. Open [the Dev project](https://supabase.com/dashboard/project/uflwuiniccqvevcafhad).
   Restore / restart it if it is paused or unhealthy.
2. Project Settings → Database → copy the **URI** connection string
   (direct, port 5432 if pg_dump fails on the pooler).
3. On the VPS:

```bash
sudo bash /opt/topsqill/topsqill-itsm-12/deploy/vps/import-schema.sh \
  'postgresql://postgres.uflwuiniccqvevcafhad:PASSWORD@HOST:5432/postgres'
```

4. Rebuild the frontend so the new URL and anon key are baked in:

```bash
su - contact
cd /opt/topsqill/topsqill-itsm-12
docker compose build --no-cache frontend
docker compose up -d
```

Until that import runs, the local database is empty: Auth works and Nest
health is `ok`, but login into the product still needs `user_profiles` /
organizations from the dump.

Do not run **Deploy Dev** until this change is on `develop`. Deploy does
`git reset --hard`, which would drop the backend `host.docker.internal`
mapping that lets Nest reach the local database.
