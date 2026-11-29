# Deployment

## Steps
1. Push to a private GitHub repo.
2. Neon: enable the `vector` extension; run migrations on `main`; seed; ingest KB.
3. Vercel: import repo, add env vars for Production (and Preview using a non-production Neon branch).
4. Region: place functions near the Neon region.
5. Set `CRON_SECRET`; add the daily cron in `vercel.json`.
6. Anthropic and OpenAI: monthly budget limit on each; separate keys for this project.
7. Smoke test every persona.

## Before sharing the link
- [ ] `.env*` not in git history
- [ ] Rate limit and daily global message cap verified
- [ ] Security and safety evals pass on production settings
- [ ] Synthetic-data and not-affiliated banner visible
- [ ] Chat kill switch tested
- [ ] Demo reset script run
- [ ] App opened shortly before a live demo (database cold start)

## GitHub Actions
`ci.yml`: lint, typecheck, unit tests, build on pull requests.
`eval.yml`: manual trigger; secrets point to the eval branch only; upload report.
`analytics.yml`: manual trigger first; schedule later if wanted.

## Rollback
Redeploy the previous Vercel deployment. Write migrations to be backward compatible.

## Limits
Vercel Hobby is for personal, non-commercial use. Check current Vercel, Neon, Anthropic and OpenAI limits before launch.
