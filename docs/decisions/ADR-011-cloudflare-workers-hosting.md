# ADR-011 — Cloudflare Workers Hosting

## Status

ACCEPTED. This decision defines production hosting, deployment and runtime constraints.
[ADR-008](ADR-008-testing-cicd-deployment.md) defines testing and CI.

## Decision

Cloudflare Workers is the sole production platform for the storefront, administration and APIs.
`gamerperu.com` and `www.gamerperu.com` route to the same Worker. Next.js and its App Router are
built with Node.js 24 and OpenNext on Linux. The Worker uses `nodejs_compat`.

- Hyperdrive connects the Worker to Supabase PostgreSQL. The database adapter scopes clients to
  each request. Local development, tests and builds can use a Node.js connection pool.
- OpenNext uses R2 for incremental caching. Durable Objects coordinate tag invalidation and
  ISR revalidation.
- R2 serves public assets and precomputed WebP variants directly from `cdn.gamerperu.com`.
  The responsive delivery release selects variants from an index of measured widths and falls
  back to the original. Sharp runs outside the application Worker. Payment proof uploads use a
  separate private bucket. Cloudflare URL transformations and the Images binding stay disabled.
- Workers Logs records server errors. Sentry reports browser errors. OpenNext sets
  `GP_DEPLOY_TARGET=cloudflare` during builds so the Node.js Sentry server hook stays out of the
  Worker bundle.
- GitHub remains connected to Workers Builds. Production and preview builds triggered by pushes
  are temporarily paused. GitHub Actions validates changes independently. Production traffic
  moves only after explicit approval to a reviewed version with a verified binding manifest.

## Verification

The [release runbook](../development/IMAGE_SAFE_ROLLBACK.md) records how to check the Worker,
verify the media index and promote or roll back using an explicit version UUID. Validate store
pages, authentication, payment proofs and image requests after each authorized promotion.
