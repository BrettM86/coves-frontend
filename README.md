# Coves Frontend

Web client for [Coves](https://coves.social), an open-source forum platform built on the [atproto](https://atproto.com/). Try it live at [coves.social](https://coves.social).

Built with [SvelteKit](https://svelte.dev/docs/kit), Svelte 5, TypeScript, and Tailwind CSS. Derived from [Photon](https://github.com/Xyphyn/photon) by [Xyphyn](https://github.com/Xyphyn) and adapted for the Coves AppView. Coves is under active development.

![Coves web client showing the Discover feed](docs/images/home-feed.png)

## How it works

```text
Browser  <──>  SvelteKit (SSR + /api/proxy/*)  <──>  Coves AppView (Go)  <──>  AT Protocol PDS / Jetstream
```

- **Server-side rendering and API proxy**: SvelteKit renders pages with SSR and forwards authenticated browser API calls through `/api/proxy/*` to the Coves AppView.
- **No tokens in the browser**: The backend owns OAuth (`/oauth/login`, `/oauth/callback`) and sets a sealed session cookie. The frontend server relays that opaque cookie as a Bearer credential on proxied requests.
- **Runtime configuration**: Every environment variable is read at runtime (`$env/dynamic/*`) so the same container image deploys across environments, with per-request nonce CSP and security headers emitted by the app.

## Quick start

Install Git, Node.js 22, and the `pnpm` version pinned in [package.json](package.json).

### Run tests (no backend or Docker required)

```sh
git clone https://tangled.org/bretton.dev/coves-frontend
cd coves-frontend
pnpm install --frozen-lockfile
pnpm run ci
```

`pnpm run ci` is the merge gate: ESLint, `svelte-check`, Vitest unit/component tests, a Node adapter production build, and the built-server SSR acceptance tier (`pnpm test:ssr`).

### Run with a local Coves stack

Create your local dev environment file:

```sh
cp .env.development.example .env.development
```

Start the backend stack from the [coves](https://tangled.org/bretton.dev/coves) repository (`make dev-up`, `make web-proxy`, and `make run-web`), then open `http://127.0.0.1:8080`. Use `127.0.0.1` rather than `localhost` so OAuth cookies and RFC 8252 redirect URIs match. You can also run `pnpm dev` directly on `:5173` while the backend (`:8081`) and Caddy proxy (`:8080`) are running.

## Self-hosting

See the [changelog](CHANGELOG.md) and [release guide](RELEASING.md) for web milestones and upgrade notes.

The frontend deploys as a standalone Docker Compose project ([docker-compose.prod.yml](docker-compose.prod.yml)) alongside a running [coves](https://tangled.org/bretton.dev/coves) backend stack and reverse proxy on the shared `coves-prod-network` Docker network.

Commit source changes before deploying. The script builds the current Git commit, excludes local edits, and records its full revision on the image. Compose reads `.env.prod` at runtime and uses the local image without pulling or rebuilding it.

```sh
cp .env.prod.example .env.prod
# Set ORIGIN, PUBLIC_INSTANCE_URL, ADDRESS_HEADER, and backend/CSP origins
./scripts/deploy.sh
```

The container listens on port `3000` on the internal Docker network only (no published host port) so the front proxy can terminate TLS and unconditionally overwrite `X-Real-IP` for per-user rate limiting.

See [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) for every runtime variable, reverse-proxy header requirements, and CSP policy notes.

## Coves ecosystem

| Repository                                                   | Purpose                               |
| ------------------------------------------------------------ | ------------------------------------- |
| [coves](https://tangled.org/bretton.dev/coves)               | Go AppView, lexicons, and aggregators |
| **coves-frontend** (this repository)                         | SvelteKit web client                  |
| [coves-mobile](https://tangled.org/bretton.dev/coves-mobile) | Flutter mobile client                 |
| [tidepool](https://tangled.org/bretton.dev/tidepool)         | Federation bridge                     |

Frontend source is hosted on [Tangled](https://tangled.org/bretton.dev/coves-frontend) and mirrored on [GitHub](https://github.com/BrettM86/coves-frontend).

## Contributing, docs, and community

- **Contributing**: [CONTRIBUTING.md](CONTRIBUTING.md) covers worktrees, test tiers, Svelte 5 and layering conventions, and pull requests.
- **Documentation**: Browse [docs/README.md](docs/README.md) — including [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) (configuration & deployment) and [docs/QA_LOOP.md](docs/QA_LOOP.md) (seeded QA & Firefox OAuth suite).
- **Issues**: Report bugs or propose changes on the [issue tracker](https://tangled.org/bretton.dev/coves-frontend/issues).
- **Community**: Questions, feedback, and meta discussion happen in [c/coves](https://coves.social/c/coves).

## Security and license

Report suspected vulnerabilities privately using [SECURITY.md](SECURITY.md) — do not open public issues for security bugs.

Coves Frontend is licensed under the GNU Affero General Public License, version 3 only ([AGPL-3.0-only](LICENSE)), same as upstream Photon. Attribution and modification details are in [NOTICE](NOTICE). The running app exposes source and license links at `/legal`, and the complete license text at `/license`.
