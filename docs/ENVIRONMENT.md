# Environment variables

The single reference for every variable the frontend reads. Code resolves
instance URLs in exactly one place — `src/lib/app/state/instance/resolve.ts` — and
the tables below describe that behaviour. If you change a default or add a
variable, update this file; `README.md`, `Dockerfile`, and
`.env.development.example` only point here.

`PUBLIC_*` variables are exposed to the browser bundle by SvelteKit. Anything
without the prefix is server-only. All are read at **runtime** (via
`$env/dynamic/*`), so the same image can be deployed to several environments.

## Backend instance

For cookie-bearing requests outside `/api/proxy/[...path]`, the hook validates
the session through `/api/me`. Proxy requests skip that preflight and relay the
opaque cookie to the requested backend endpoint. An authenticated browser's
401 response expires the client session for that cookie generation, shows a
persistent re-login prompt, and revalidates the root session data
(`invalidate('app:session')`) once the router is idle; anonymous 200 responses
from OptionalAuth endpoints cannot signal expiration.

| Variable                       | Read by         | Required              | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------ | --------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PUBLIC_INSTANCE_URL`          | browser, server | **yes in production** | The Coves backend as reachable from the browser (e.g. `https://coves.social`). The server refuses to boot in production without it, even if `PUBLIC_INTERNAL_INSTANCE` is set, because the browser can only ever see this value. In dev the OAuth cookie is scoped to this host, so `hooks.server.ts` redirects any other hostname to it (RFC 8252 requires `127.0.0.1`, not `localhost`). The frontend must be served on this URL's origin (in production, the same origin as `ORIGIN`) for markdown links to its own `/profile/<id>` or `/u/<id>` pages to open in-app: a link opens in-app only when its origin equals this one. If the origins differ, those links keep their external href and never open a different identity. |
| `PUBLIC_INTERNAL_INSTANCE`     | server          | no                    | Server-only shortcut to the backend for `hooks.server.ts` (`/api/me` validation) and the `/api/proxy` upstream — e.g. `http://appview:8080` on a Docker network, or `http://127.0.0.1:8081` in dev to skip the Caddy loop. Falls back to `PUBLIC_INSTANCE_URL`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `ALLOW_HTTP_INTERNAL_INSTANCE` | server          | no                    | `"true"` to let the production proxy talk plaintext `http://` **only** to the origin of `PUBLIC_INTERNAL_INSTANCE` (which must then carry an explicit `http://` scheme). Any other `http://` target is still rejected with 400.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `PUBLIC_INSTANCE_DOMAIN`       | browser, server | no                    | The domain communities hosted by this instance are "local" to — the `origin` the AppView reports for them (`gaming@coves.social`). Community URLs drop the `@origin` suffix (`/c/gaming`) exactly when the origin equals this value; every other origin is linked as `/c/name@origin`. Defaults to the hostname of `PUBLIC_INSTANCE_URL`, which matches production (the AppView is served from the instance domain, its `did:web`). Set it when the two differ, e.g. in development where the AppView is reached at `127.0.0.1` but communities carry the configured instance domain.                                                                                                                                                |
| `PUBLIC_LOCK_TO_INSTANCE`      | browser, server | no (default `true`)   | When `true`, login is pinned to `PUBLIC_INSTANCE_URL`: the login UI hides the instance field and `POST /api/auth/login` rejects any other origin with 403. Set `false` to allow arbitrary instances.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

Resolution precedence:

- **Browser** → `PUBLIC_INSTANCE_URL`.
- **Server** (SSR fetches, hooks, all proxy requests) → `PUBLIC_INTERNAL_INSTANCE`, else `PUBLIC_INSTANCE_URL`.
- **Proxy** → the operator-configured upstream above, normalised to `https://` when it has no scheme. Session account data never selects the destination. The proxy relays the opaque session cookie as a Bearer credential and lets the requested backend endpoint validate it; the hook skips `/api/me` for proxy requests.
- Neither set → hooks and proxy return a hard configuration error; nothing ever falls back to a third-party host.

## Deployment (adapter-node)

| Variable            | Required                       | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ORIGIN`            | **yes in production**          | Public URL of this frontend (e.g. `https://coves.social`). adapter-node needs it for correct origin / form-action checks. Its scheme also decides whether requests count as https, which gates the CSP `upgrade-insecure-requests` directive. Production startup fails when it is unset (builds and development are exempt) — without it adapter-node trusts the client `Host` header for `event.url` and origin checks.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `CSP_VIDEO_ORIGINS` | no                             | Origins `<video>`/`<audio>` may stream from — the CSP `media-src` directive — whitespace- or comma-separated absolute `http(s)` origins (e.g. `https://pds.coves.me https://tdpl.io`). Video is served straight from the hosting PDS rather than the image proxy, so list every PDS whose blobs the instance shows. `self`, `blob:` and the `PUBLIC_INSTANCE_URL` origin are always allowed; unset = only those, and video from any other host is blocked by the browser (fail-closed, no server-side signal). A malformed entry refuses to boot.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `ADDRESS_HEADER`    | **yes behind a proxy**         | Header adapter-node reads for `getClientAddress()` — set it to `x-real-ip` and make the reverse proxy in front of the frontend populate that header (Caddy: `header_up X-Real-IP {remote_host}`). `/api/proxy` stamps the resolved address onto upstream requests as `X-Forwarded-For` / `X-Real-IP`, so without this the backend sees the proxy's own address for every user and rate-limits them all in one bucket. When it is set but a request arrives without the header, adapter-node throws; the proxy catches that and forwards with no address stamp, so requests still succeed. **The front proxy must overwrite this header unconditionally on every request** (`header_up` does; a merely additive config does not) — if a client-supplied `X-Real-IP` can survive to the frontend, the address stamped onto upstream requests is attacker-controlled and rate limits can be evaded or poisoned. The alternative is `ADDRESS_HEADER=x-forwarded-for` with `XFF_DEPTH=1`, which counts back one trusted hop from the right of the chain. Setting this at all makes adapter-node trust that header on **every** connection, with no notion of which peer is allowed to assert it, so the Node listener (port 3000) must be reachable only from the trusted reverse proxy — bound to loopback or confined to the container network, never published directly — because any client that can open a connection to it simply sets its own `X-Real-IP`. |
| `BODY_SIZE_LIMIT`   | set by docker-compose.prod.yml | Largest request body adapter-node accepts, in bytes. Production pins `10500000` in the compose file. It is one global setting for every route, sized for 10 MB image uploads; Caddy is the per-route cap (`social.coves.media.uploadImage` 10500000, `social.coves.actor.updateProfile` 1500000, everything else 1 MB). A body over the limit gets a 413 from `/api/proxy` without reaching the backend. Unset, adapter-node's 512K default applies and refuses avatar updates near 1 MB.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `NODE_ENV`          | set by the Dockerfile          | `production` in the runtime image.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `ADAPTER`           | build-time only                | `node` (Docker) or `static`; anything else uses adapter-auto.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `LOG_STACKS`        | no (default on)                | Set `0` to omit stack traces from the structured server log. Stacks are scrubbed like everything else; default on.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

## Logging

Server log lines are single JSON records written to stderr, one per event.
Server-only code logs through `src/lib/server/log.ts`; universal modules use
`src/lib/app/util/log`, and under SSR both reach the same emitter, so both
kinds of line carry the same envelope. Messages, fields, stacks and URLs pass
through a secret scrubber first, and each line carries the `requestId` that the
response's `x-request-id` header repeats. In the browser that same `log` call
prints plain console output instead.

## Security headers

The app owns every browser-facing security header — `Content-Security-Policy`,
`Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options`,
`X-Content-Type-Options`, `Cross-Origin-Opener-Policy` — in
`src/lib/server/security-headers.ts`, applied by `src/hooks.server.ts` to every
response that reaches hooks. Static assets and prerendered pages are served by
adapter-node (sirv) ahead of hooks and get only the edge's baseline headers.
`svelte.config.js` declares `script-src` (Kit attaches its per-request nonce)
plus the three directives a static build must keep.

The reverse proxy must not overwrite these: the production Caddyfile emits its
copies with set-if-absent semantics (`header ?Name`) and unconditionally adds
only what the app cannot see — HSTS, TLS, body limits. The launch gate is
`curl -sI -H 'Accept: text/html' https://coves.social/` showing a `'nonce-'` in `script-src` (the `Accept` header matters: the production Caddyfile routes a bare-`*/*` request at the apex to the ActivityPub instance actor, not the web app).

Policy decisions recorded here:

- `img-src` allows any `https:` host — post and comment bodies may hotlink
  images (the markdown renderer emits raw hrefs). An image cannot run script.
- `frame-src` is a fixed allowlist (`src/lib/app/util/embed-hosts.ts`) shared
  with the YouTube-frontend chooser; it is not configurable by environment.
- `connect-src` is `self` plus the `PUBLIC_INSTANCE_URL` origin. There is no
  UI for logging into a different instance (the Photon-era guest login was
  removed with this policy), so `PUBLIC_LOCK_TO_INSTANCE` must stay `true`;
  re-enabling multi-instance use means adding the chosen instance to
  `connect-src` from the session as well as restoring that UI.
- `/signup` alone adds `https://challenges.cloudflare.com` to `script-src` and
  `frame-src` for the Cloudflare Turnstile widget.

## Signup

| Variable                    | Default                                   | Description                                                                                                                                                                                                                                                 |
| --------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_HANDLE_SUFFIX`      | `.coves.social` (dev: `.local.coves.dev`) | Suffix `/signup` appends to the chosen username to form the handle; a missing leading `.` is added. Must match the backend's handle domain. Unset, dev uses `.local.coves.dev` and production `.coves.social`.                                              |
| `PUBLIC_TURNSTILE_SITE_KEY` | dev: Cloudflare test key; prod: none      | Cloudflare Turnstile site key for `/signup`. Unset in dev uses Cloudflare's always-pass test key `1x00000000000000000000AA`; unset in production renders no usable widget, so signup cannot request an email code. Must pair with the backend's secret key. |

## Rendering

| Variable             | Default        | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| -------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PUBLIC_SSR_ENABLED` | unset (**on**) | Server-side rendering, enabled by default; set `false` as the ops kill switch (runtime-read, so rolling back is a container restart with the flag, not a rebuild). The former blockers — the cross-request locale race and the guest-rendered flash — are fixed and pinned by the `pnpm test:ssr` acceptance tier. Remaining rough edges, none of them regressions from CSR: error pages render in `en` until locale stamping moves into `hooks.server.ts`, and the first production enable should verify DPoP `htu`/Host handling against the compose stack (server-side calls carry `Host: appview:8080`). |

## Appearance and default settings

All optional. Booleans accept `true`/`false`. They seed a new user's settings
(`src/lib/app/state/settings.svelte.ts`); users can change them afterwards.

| Variable                        | Default        | Description                                              |
| ------------------------------- | -------------- | -------------------------------------------------------- |
| `PUBLIC_THEME`                  | Coves default  | Theme page export or colours only. The name is ignored.  |
| `PUBLIC_COLORSCHEME`            | `system`       | `system`, `light` or `dark`.                             |
| `PUBLIC_FONT`                   | `inter`        | Font preset.                                             |
| `PUBLIC_LANGUAGE`               | browser locale | Force a UI language code.                                |
| `PUBLIC_VIEW`                   | `compact`      | Feed view: `compact`, `cozy`, …                          |
| `PUBLIC_DEFAULT_FEED`           | `discover`     | Default feed listing.                                    |
| `PUBLIC_DEFAULT_FEED_SORT`      | `hot`          | Default post sort.                                       |
| `PUBLIC_DEFAULT_FEED_TIMEFRAME` | `all`          | Default timeframe for time-bound sorts.                  |
| `PUBLIC_DEFAULT_COMMENT_SORT`   | `hot`          | Default comment sort.                                    |
| `PUBLIC_EXPANDABLE_IMAGES`      | `true`         | Click-to-expand images in the feed.                      |
| `PUBLIC_EXPAND_IMAGES`          | `true`         | Show images expanded by default.                         |
| `PUBLIC_MARK_READ_POSTS`        | `true`         | Visually mark read posts.                                |
| `PUBLIC_MARK_POSTS_AS_READ`     | `true`         | Mark posts as read when opened.                          |
| `PUBLIC_HIDE_DELETED`           | `false`        | Hide deleted content.                                    |
| `PUBLIC_HIDE_REMOVED`           | `false`        | Hide moderator-removed content.                          |
| `PUBLIC_EXPAND_SIDEBAR`         | `true`         | Sidebar open by default.                                 |
| `PUBLIC_EXPAND_COMMUNITIES`     | `true`         | Sidebar "communities" section open.                      |
| `PUBLIC_EXPAND_FAVORITES`       | `true`         | Sidebar "favorites" section open.                        |
| `PUBLIC_EXPAND_MODERATES`       | `true`         | Sidebar "moderates" section open.                        |
| `PUBLIC_NSFW_BLUR`              | `true`         | Blur NSFW media.                                         |
| `PUBLIC_MODLOG_CARD_VIEW`       | unset          | Card view for the modlog.                                |
| `PUBLIC_DEBUG_INFO`             | `false`        | Show debug info in the UI.                               |
| `PUBLIC_LEFT_ALIGN`             | `false`        | Left-align the layout.                                   |
| `PUBLIC_LIMIT_LAYOUT_WIDTH`     | `true`         | Constrain the layout width.                              |
| `PUBLIC_DEDUPLICATE_EMBED`      | `true`         | Collapse duplicate link embeds.                          |
| `PUBLIC_COMPACT_FEATURED`       | `true`         | Compact featured posts.                                  |
| `PUBLIC_REVERSE_ACTIONS`        | `false`        | Reverse the post action bar order.                       |
| `PUBLIC_TITLE_OPENS_URL`        | `false`        | Post titles open the linked URL.                         |
| `PUBLIC_FULL_MARKDOWN`          | `false`        | Enable the full markdown feature set.                    |
| `PUBLIC_BADGES`                 | unset          | JSON map of DID → badge labels shown next to user names. |
| `PUBLIC_INSTANCE_TYPE`          | unset          | Legacy Photon hint (`piefedalpha`); unused on Coves.     |

## Examples

Local development (copy `.env.development.example` to `.env.development`, loaded
automatically by Vite):

```dotenv
PUBLIC_INTERNAL_INSTANCE=http://127.0.0.1:8081
PUBLIC_INSTANCE_URL=http://127.0.0.1:8080
```

Production container — the committed template is `.env.prod.example`, loaded by
`docker-compose.prod.yml` via `env_file` and deployed with `scripts/deploy.sh`:

```dotenv
ORIGIN=https://coves.social
ADDRESS_HEADER=x-real-ip
PUBLIC_INSTANCE_URL=https://coves.social
PUBLIC_INTERNAL_INSTANCE=http://appview:8080
ALLOW_HTTP_INTERNAL_INSTANCE=true
CSP_VIDEO_ORIGINS=https://pds.coves.me https://coves.me https://tdpl.io
# Overridden by docker-compose.prod.yml; used only outside compose.
BODY_SIZE_LIMIT=10500000
```

## Sign-in handle resolution

Before starting OAuth, the SvelteKit server checks that the submitted handle
resolves by calling `com.atproto.identity.resolveHandle` on this deployment's
AppView (`PUBLIC_INTERNAL_INSTANCE`, else `PUBLIC_INSTANCE_URL`). No other
outbound access is needed: the AppView answers handles it has indexed from its
database and resolves the rest itself, so handles that exist only on a local or
self-hosted PDS pass the check. The request carries the client's address
(`X-Forwarded-For` / `X-Real-IP`, see `ADDRESS_HEADER`) so the AppView rate
limits per user rather than per frontend container. Requests time out after
10 seconds. Missing handles stay on the sign-in form with a snackbar; network
failures and AppView errors ask the user to retry and are logged. The Coves
backend still performs OAuth authentication after the check succeeds.

## OAuth return pages and local regression tests

The frontend passes a local `redirect` destination to Go's `/oauth/login`.
Go owns browser binding, provider state, the callback, and session creation.
Successful login returns to the saved path, query, and fragment; failures return
to `/login?error=<known-code>&redirect=<saved-path>`. The frontend displays the
error on arrival, removes only the `error` query parameter, and clears the
message when retry begins. Reloading or returning through browser history does
not restore the consumed error; the destination remains available for retry.
Component login links preserve fragments, while protected-route load functions
preserve the path and query without reading SvelteKit's restricted URL hash.
The frontend no longer has a callback route; Go's `/oauth/callback` completes
login. Deploy this frontend with the matching backend and its migration
`047_web_oauth_binding.sql`; keep the provider callback at `/oauth/callback`.

### Seeded QA entry

`node scripts/qa-run.mjs` is the seeded QA entry. In the designated development
stack, first verify the host, backend source checkout, Compose project/volumes,
local PDS registration PLC and local account resolution. Set up the managed
AppView with saved WEB mode (`go run ./cmd/dev-seed appview start --mode web` in
the verified backend checkout); stop/preserve any unmanaged process before that
setup. Restore preserves saved mode. Align Caddy, Vite and Go with the reviewed
frontend/backend checkouts; do not start an old checkout through `make run-web`.
The browser normally reaches Caddy at `http://127.0.0.1:8080`, Go at `:8081` and
Vite at `:5173`. Manifest `appview` is the backend endpoint, not the browser origin.
Required environment setup and real snapshot-versus-reseed verification belong
to the real QA run; the wrapper's URL validation alone cannot prove them.

| Variable                    | Runner contract                                                                                     |
| --------------------------- | --------------------------------------------------------------------------------------------------- |
| `QA_BACKEND_HOST`           | Required SSH alias, letters/digits/dot/underscore/hyphen, beginning with a letter or digit.         |
| `QA_BACKEND_CHECKOUT`       | Required absolute path on that host. Passed literally with POSIX shell quoting; no NUL.             |
| `PDS_URL`                   | Required verified local HTTP provider origin; no public fallback.                                   |
| `OAUTH_WEB_BASE_URL`        | Local HTTP browser origin; defaults to `http://127.0.0.1:8080`.                                     |
| `OAUTH_TEST_ACCOUNT_FILE`   | Runner overrides it with the absolute `.dev-seed/oauth-test-account.json` in its frontend checkout. |
| `PLAYWRIGHT_NO_COPY_PROMPT` | Runner sets `1`; retained Playwright config also suppresses failure page snapshots.                 |

Origins allow `localhost`, `127.0.0.1` or `[::1]`, with an optional port and root
path only; credentials, queries and fragments are refused. Fetched manifest PDS
must match the configured scheme/port and host (`localhost`/`127.0.0.1` aliases
are accepted). Keep the configured spelling consistent with the provider.

```sh
QA_BACKEND_HOST=<dev-host-ssh-alias> \
QA_BACKEND_CHECKOUT='<absolute backend checkout>' \
PDS_URL=http://localhost:3001 \
node scripts/qa-run.mjs
```

Fill in the SSH alias and absolute checkout of the dev backend host. For a distinct proxy port,
set `OAUTH_WEB_BASE_URL`, `PUBLIC_INSTANCE_URL` and backend
`APPVIEW_PUBLIC_URL` to that same browser origin and point that proxy only at the
reviewed Vite/Go ports. Avoid concurrent proxies sharing a listener. The
frontend's configured AppView continues to resolve local handles through the
local PLC/PDS; no public resolver is introduced.

The runner uses SSH argument arrays and a safely quoted remote checkout to call
`make dev-seed-restore` exactly once, then fetches the current
`.dev-seed/manifest.json` and `.dev-seed/oauth-test-account.json`. Restore may
fall back to reseeding; a successful invocation does not prove snapshot restore.
Manifest version must be 1, with `accounts.mari`; the fetched account's nonempty
`{handle,password,did}` strings must match it exactly. Extra account keys are
ignored. Both JSON payloads are validated before either final file is published.
Local `.dev-seed/` is ignored and mode 0700; files are regular 0600 files written
through private staging and atomic rename. Symlinks are refused. Never source,
print, commit or copy these credential-bearing JSON payloads into a status log.
Failure never launches OAuth using stale files; earlier finals may remain after
a failed attempt and are not a freshness signal. Restore/fetch/OAuth failures
preserve the actual child status; configuration, validation, filesystem or
spawn/signal errors fail safely. Diagnostics omit private child streams.

The existing `pnpm test:oauth` remains available for a direct real Firefox run
with `OAUTH_TEST_ACCOUNT_FILE` pointing to the freshly fetched private account;
it does not restore. Install the pinned Firefox with
`pnpm exec playwright install firefox` during real QA setup if necessary.
Firefox, workers 1, retries 0, trace/screenshot/video off and
`PLAYWRIGHT_NO_COPY_PROMPT=1` remain required. Do not capture password/consent or
callback pages, form values, authenticated cookies or provider URLs. Safe
post-login content observations may be recorded without private identity data.
The tier covers real local authorization/return/session, denied consent, stable
error rendering and retry. Missing infrastructure/account configuration is a
failure. It is separate from backend-free `pnpm run ci`.

Continue with all sections in [QA_LOOP.md](QA_LOOP.md) (interactive sections
1–8 and automated section 9). Section 4 creates
its own `postWithComments` at section time; section 6 creates a distinct fresh
`blockTarget`. Credential-bearing fixture outputs use private files, not logs.
Other creation flows own their new writes and subscription checks normalize
their own state. The next suite entry restores baseline. No standalone snapshot
subcommand, exhaustive inventory or baseline comparison is required.
