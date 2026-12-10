# Contributing to Coves Frontend

Bug fixes, tests, and documentation improvements are welcome. For a new feature
or a change to authentication, moderation, or privacy behavior, open an
[issue](https://tangled.org/bretton.dev/coves-frontend/issues) to discuss it first.

Bug reports should include reproduction steps, the affected revision, browser,
and what happened versus what you expected. Remove credentials and personal data
from logs. Report vulnerabilities privately through [SECURITY.md](SECURITY.md).

## Development

Install Node.js 22 and the `pnpm` version specified in [package.json](package.json)
(`packageManager`). Install dependencies and run the unit tests to check your
setup; they need no backend or Docker:

```sh
pnpm install --frozen-lockfile
pnpm test:ci
```

Use an isolated worktree for feature work. From an up-to-date `main`:

```sh
git worktree add ../coves-frontend-my-change -b my-change main
cd ../coves-frontend-my-change
```

For full-stack local development, copy
[.env.development.example](.env.development.example) to `.env.development` and
start the backend dev stack from the
[coves](https://tangled.org/bretton.dev/coves) repository (`make dev-up`,
`make web-proxy`, and `make run-web`). By default, Caddy serves the app at
`http://127.0.0.1:8080`, proxying to the Go AppView on `:8081` and Vite on
`:5173`. Open the app at `127.0.0.1:8080` rather than `localhost` so OAuth
cookies and RFC 8252 redirect URIs match. See
[docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) for configuration details.

## Tests

Start behavioral changes with a failing test, and reproduce bugs before fixing
them. Put most coverage in unit and jsdom component tests; use the SSR tier for
server rendering and request isolation; use the real-browser Playwright tier for
behavior that needs the running local stack.

| Command                   | Runs                                                                               |
| ------------------------- | ---------------------------------------------------------------------------------- |
| `pnpm lint`               | ESLint with zero warnings allowed                                                  |
| `pnpm check`              | `svelte-kit sync` and `svelte-check` type checking                                 |
| `pnpm test`               | Vitest unit and component tests in watch mode                                      |
| `pnpm test:ci`            | Vitest unit and component tests (single run)                                       |
| `pnpm test:ssr`           | Built-server SSR acceptance and isolation tests (`tests/ssr/`)                     |
| `pnpm run ci`             | The required merge gate: lint, check, unit tests, Node build, and SSR tier         |
| `pnpm test:oauth`         | Real Firefox Playwright OAuth and notification tests (requires local stack)        |
| `node scripts/qa-run.mjs` | Seeded QA entry: restores dev stack, refreshes credentials, runs `pnpm test:oauth` |

`pnpm run ci` mirrors CI and needs no backend or Docker. `pnpm test:oauth` and
`node scripts/qa-run.mjs` are separate real-browser tiers requiring Firefox and
the local backend stack; missing infrastructure and unexpected skips are
failures. See [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) and
[docs/QA_LOOP.md](docs/QA_LOOP.md) for prerequisites and the QA runbook.

## Code changes

- Keep changes focused. Leave unrelated cleanup for another pull request.
- Write Svelte 5 with runes (`$state`, `$derived`, `$effect`, `$props`,
  `$bindable`), `{#snippet}` / `{@render}`, and `onclick`. Do not add Svelte 4
  stores for component state, `$:` reactive statements, `export let`, or slots.
- Follow the module layering enforced by [eslint.config.js](eslint.config.js):
  `routes → feature → ui → app → api`, with `src/lib/ui/kit/` as a leaf under
  `ui`, `src/lib/server/` for server-only code, and `src/lib/types/` shared
  across layers.
- Keep design tokens in the `@theme` block of [src/app.css](src/app.css).
- Fix TypeScript errors at the source rather than using `@ts-ignore` or
  unchecked non-null assertions (`!`).
- Keep authentication tokens server-side: never expose session credentials to
  browser JavaScript, preserve the `/api/proxy` header allowlist, and never log
  credentials or personal data.
- Update [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) when adding or changing an
  environment variable or its default.
- Format changes with `pnpm format` before committing.

## AI-assisted contributions

AI and LLM tools are welcome. You are responsible for the changes you
submit: review properly, and run the relevant checks.

Keep pull requests focused and manageable to review. Around 1,000 changed
lines (additions plus deletions, including tests) is a guideline, not a hard
limit. Exclude generated files and lockfiles from that count. For larger
changes, consider splitting them into independently reviewable pull requests;
if the change needs to stay together, explain why in the description.

## Pull requests

Open a pull request against `main`. Explain the problem and what changed, link
any related issue, and list the checks you ran. Say which checks failed or
couldn't be run. Check documentation links against the files in the repository.

A passing `pnpm run ci` is required before merge. If you cannot run it locally,
mention that in the pull request. Maintainers review and squash changes into
`main`.
