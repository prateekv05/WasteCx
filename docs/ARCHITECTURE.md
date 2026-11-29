# Architecture

```
Browser: /customer  /staff  /manager
        |
Next.js on Vercel
  API routes -> session -> rate limit
  Agent runner (AI SDK, max 6 steps)
  Tools -> services (permission checks) -> domain rules
        |                      |
  Anthropic API (chat)   Neon Postgres + pgvector
  OpenAI API (embeddings)
                         (simulated CRM, billing, dispatch, tickets, KB, logs)
        ^
  evals/ (laptop or GitHub Actions)    analytics/ (Python batch)
```

## Request flow: chat
1. `POST /api/chat` reads the signed session cookie; reject if not a customer.
2. Rate limit by IP and session. Reject oversized messages (over 1,000 characters).
3. Load conversation history from the database, never from client-supplied history.
4. Run the agent with tools bound to the session.
5. Stream the reply; persist messages, tool calls, tokens, latency.
6. Write tools return a `pending_action`; the UI renders a confirmation card.
7. `POST /api/actions/:id/confirm` rechecks ownership, expiry (10 minutes) and eligibility, then executes idempotently.

## Boundaries
- `domain/`: pure functions (schedule, holiday shift, eligibility, quotes).
- `services/`: with `db/` (schema, seed, reset), the only code that queries the database. Every function takes a
  `Session`, except the one lookup that turns cookie claims into a session.
- `agent/`: wraps services as tools; no SQL. `createTools` closes over the session, so tool input never names
  an account.
- Confirmation: `confirmAction` in `services/actions.ts` turns a pending action into one ticket. The endpoint
  that calls it arrives with the chat UI.
- Simulated systems sit behind ports so real APIs could replace them. `DispatchPort` is built; `BillingPort`
  and `CrmPort` are added when needed, and account reads are plain services until then.

## Failure handling
Timeouts of 5 s per attempt on a simulated system, 2 retries with backoff (200 ms, 400 ms) for reads only. On
failure the tool returns `{status:"unavailable"}` and the agent escalates. `DISPATCH_FAIL=1` forces failure for demos and tests.
If the model API fails, show a plain fallback with a "contact a person" button that works without the model.

## Models
Names come from env vars. Defaults: chat `claude-haiku-5-5`, judge `claude-haiku-5-5` (Anthropic; chosen for low cost), embeddings
`text-embedding-3-small` (OpenAI, 1536 dimensions). Confirm availability and price in provider docs before use.

## No worker
Chat is request/response. Evals and analytics run outside Vercel. A daily Vercel cron may compute metric rollups,
protected by `CRON_SECRET`. Use the Neon serverless WebSocket driver where transactions are needed.

## Demo authentication
Persona picker sets a signed, httpOnly, `sameSite=lax` cookie (`jose`, HS256, 8 hours), `secure` in production.
It holds the role and account number; the account ID is looked up on each request, for allow-listed personas
only. Each role page checks the session itself. This is not real authentication; say so in the UI.
