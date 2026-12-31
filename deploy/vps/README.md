# Piko on the owner's existing VPS

Templates only: no server, hostname, private port or proxy has been verified. Do not install until the SSH target and owner-controlled HTTPS hostname are supplied and inspected. Vercel configuration was removed at the owner's direction.

## Runtime architecture

Browser → `/api/v1/*` → `src/lib/auth.ts` validates Supabase Auth user and `piko_profile` → `src/lib/supabase.ts` sends user-token HTTPS POST to `/rest/v1/rpc/piko_*` → PostgreSQL security-definer functions enforce `auth.uid()`, active app role and domain guards. Browser API responses contain role-filtered fields. `pg` is used by maintenance scripts/tests only; no direct PostgreSQL connection or pool is created by web requests/build. Never introduce a privileged database login into the web service to solve deployment connectivity.

Runtime requires `APP_BASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and production `NODE_ENV`. Public values must be present at build time; build and runtime must target the same Supabase project. `src/lib/supabase-config.ts` rejects a mismatched URL or nonpublishable key; API Origin validation rejects missing/mismatched `APP_BASE_URL`. Do not copy the development env wholesale. No production fixture flags, DB URL, admin key or employee password belong in `/etc/piko/web.env`.

Maintenance only: existing `scripts/cloud-target.mjs` parses the approved DATABASE_URL and supplies explicit TLS `rejectUnauthorized:true`. It passes discrete connection fields, so URL SSL parameters cannot replace the SSL object. With official CA loaded before Node startup via NODE_EXTRA_CA_CERTS, verification previously passed. Keep CA outside repo; preserve certificate verification. Direct versus session-pooler choice belongs to maintenance connectivity and requires inspecting the actual configured endpoint and VPS network; web needs HTTPS egress on 443 only. No VPS network has been tested yet.

## Read-only VPS inspection after access is supplied

Use the supplied SSH alias and strict host-key verification. Inspect `cat /etc/os-release`, `node --version`, `npm --version`, `free -h`, `df -h`, `nproc`, `ss -ltn`, running services, proxy virtual hosts/certificates, firewall and deployment-directory permissions. Do not stop existing applications. Check DNS A/AAAA, outbound HTTPS to the approved Supabase hostname, free loopback port and existing proxy. Confirm Node >=22.22.2 <23. If a DB maintenance connection is needed, verify its actual approved direct/session-pooler endpoint with CA, never guess transaction pooling credentials.

## Release installation (after target-specific approval)

1. Inspect the release commit and ensure no secrets/artifacts are in it. Transfer only the reviewed repository/commit; never `.env.local` or a local `.next` built for another origin.
2. Create an isolated release directory `/srv/piko/releases/<commit>`, unprivileged `piko` account and protected `/etc/piko/web.env` readable only by the service. Use owner-approved paths if other apps already use these.
3. Populate env privately from `web.env.example`. Choose a verified free port and exact HTTPS origin. Build as an unprivileged account with that environment available:

   ```sh
   npm ci
   npm run build -- --webpack
   ```

4. Review/copy `piko.service.example`, adjusting executable, WorkingDirectory and free port. Keep `/srv/piko/current` pointing to the reviewed release. Ensure `.next` is writable by the service for cache. Validate service with `systemd-analyze verify`; start isolated service only after approval. It binds loopback and restarts on failure.
5. Merge `nginx.conf.example` only if Nginx is already the chosen proxy; otherwise adapt the existing Caddy/proxy. Choose existing certificate provisioning/renewal. Run proxy config validation before reload; never overwrite unrelated virtual hosts. Confirm internal port is not publicly reachable.
6. Verify `curl -fsS http://127.0.0.1:<port>/login`, then the real HTTPS origin. Exact Host and Origin matter; do not trust arbitrary forwarded headers or disable CSRF checks. Production cookies are HttpOnly, Secure, SameSite=Strict, Path=/.

## Acceptance and rollback

GET `/login` is the existing web health check. Existing read-only smoke test covers login, refresh, role access, logout, 18 items and 19 pcs on localhost; its local-origin guard deliberately cannot prove public deployment. For the actual HTTPS target, manually or with a reviewed HTTPS-only harness repeat the same actions using existing accounts, with no inventory posting. Check cookie flags, failed API access after logout, Management-only reference prices, mobile navigation, browser console and service logs without logging secrets. Public signup remains disabled. No OAuth callback route is used.

Keep a previous compatible release and env configuration. Rollback switches `/srv/piko/current` back and restarts **only** piko, then runs health/auth smoke. Never roll back inventory or migrations for a web rollback. On first release, stop exposure and fix forward if no previous app release exists. Confirm SIGTERM exits cleanly within TimeoutStopSec on the real VPS; not yet verified here.

Physical checklist: iPad/Safari and Android login, refresh, keyboard scroll, menu touch, logout; camera permission/close and printer label remain physical UAT tasks. Emulated viewport tests do not count as device PASS.

## Missing owner input

SSH host/alias, username, port and approved key/agent mechanism; dedicated hostname and current DNS/proxy ownership; approval for that specific server's isolated service/proxy/DNS/TLS changes. No new infrastructure purchase is required by this plan. No push or remote change is authorized by merely having these templates.

## Current local release evidence

69/69 unit tests, ESLint, TypeScript, Webpack production build and 49/49 safe browser tests passed. Existing-account local production-server login/refresh/logout/stock smoke passed (1 test, three roles). Read-only PostgreSQL verification using the existing configured pooler and official CA succeeded with certificate validation enabled: 18 items, 10 categories, 19 pcs, 3 Auth users, 3 app users, 22 migration hashes and no mismatch. This proves the maintenance connection from the local machine, not VPS networking or the pooler's exact session/transaction mode. No direct PG mode is selected for web runtime because no such connection exists there.

Scoped secret-pattern review covered tracked and nonignored untracked files; only synthetic database URL fixtures matched. No gitleaks executable is available; this review is not proof of absence of secrets. Git excludes `.env.local`, build output and screenshots. Full server-side syntax validation of systemd/proxy templates and public HTTPS acceptance require the actual VPS. No source logic, inventory data or applied migration changed for this release preparation.
