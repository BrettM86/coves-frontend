# Security policy

## Supported versions

Coves does not maintain multiple release lines. Security fixes land on `main`; operators should update to the newest revision.

## Reporting a vulnerability

Do not disclose a suspected vulnerability in a public issue, discussion or pull request before maintainers have had a chance to investigate.

Email `support@coves.social` with the subject `Security vulnerability`. This is the only private reporting channel; GitHub private vulnerability reporting is not enabled for this repository. Include, where possible:

- the affected component and revision;
- the impact and required preconditions;
- reproduction steps or a minimal proof of concept;
- any suggested mitigation; and
- how you would like to be credited.

Leave out real user data and production credentials, and avoid unnecessary access to third-party systems. Maintainers will coordinate validation, the fix and disclosure with the reporter.

How this frontend handles response security headers, session cookies, proxy header filtering, `ORIGIN`, and `ADDRESS_HEADER` trust boundaries is described in [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) (see also [src/lib/server/security-headers.ts](src/lib/server/security-headers.ts) and [`src/routes/api/proxy/[...path]/+server.ts`](src/routes/api/proxy/%5B...path%5D/+server.ts)). Backend authentication, firehose trust, outbound requests, and stored credentials are documented in the [coves](https://tangled.org/bretton.dev/coves) repository.
