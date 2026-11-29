# Data model

UUID primary keys unless noted. `created_at timestamptz` on all tables. Dates are district-local (`date`).

## Simulated business systems
| Table | Key columns |
|---|---|
| districts | code PK (N, S), name, timezone, report_window_hours, setout_time, bulk_free_items, bulk_item_fee_cents, return_trip_fee_cents |
| accounts | account_no unique, name, type (residential, commercial), district_code, address, status (active, suspended), balance_cents |
| services | account_id, kind (trash, recycling), weekdays int[] (1=Mon), cart_size, monthly_cents |
| routes | code, district_code |
| collection_stops | account_id, service_kind (trash, recycling), route_code, service_date, status (pending, completed, missed, not_out, blocked, contaminated, delayed, unknown), completed_at, eta, new_date, driver_note; unique(account_id, service_kind, service_date) |
| service_alerts | district_code, route_code null, starts_on, ends_on, message |
| holidays | district_code, date, name; unique(district_code, date) |
| invoices | account_id, period_start, period_end, total_cents, status |
| invoice_lines | invoice_id, description, amount_cents, kind (base, extra_pickup, bulk, late_fee, tax) |

## Customer service
| Table | Key columns |
|---|---|
| conversations | account_id, status (open, resolved, escalated, abandoned), reason_category, resolved_confirmed bool null, synthetic bool (seeded dashboard history) |
| messages | conversation_id, role, content, citations jsonb |
| tool_calls | message_id, model_run_id, name, input jsonb, status, output_summary jsonb, latency_ms |
| pending_actions | conversation_id, account_id, kind (missed_pickup, return_trip, container, bulk_pickup), payload jsonb, expires_at, executed_at, result_ticket_id null |
| tickets | ref unique (GD-T-000001), account_id, conversation_id, type, service_date, status (open, in_progress, resolved), priority (low, normal, high, urgent), escalated bool, reason_code, ai_summary, recommended_action, assignee |
| ticket_events | ticket_id, actor_role, kind, note |
| bulk_bookings | account_id, date, items jsonb, fee_cents, ticket_id |
| feedback | conversation_id, rating 1-5, solved bool, comment |

Ticket types: missed_pickup, return_trip, container, bulk_pickup, collection_dispute, billing_dispute, service_change, general.
Unique partial index: `(account_id, type, service_date)` where status <> 'resolved' and service_date is not null.
Unique partial index: `(conversation_id, reason_code)` where escalated and status <> 'resolved' (one open escalation per conversation and reason).
Return-trip fee is stored in the pending_action payload and on the ticket only; never as an invoice line.

## AI operations
| Table | Key columns |
|---|---|
| kb_documents | slug unique, title, district_code null, updated_on |
| kb_chunks | document_id, heading, content, embedding vector(1536) |
| model_runs | conversation_id, model, prompt_version, input_tokens, output_tokens, cost_microusd, latency_ms, error |
| audit_log | actor_role, actor_id, action, target, detail jsonb |
| rate_limits | key, window_start, count; primary key (key, window_start) |
| capability_flags | name PK, enabled, updated_by |
| daily_metrics | date, district_code, metric, value |
| eval_runs | git_sha, model, prompt_version, started_at, totals jsonb |
| eval_results | run_id, scenario_id, passed, checks jsonb, transcript jsonb, latency_ms, cost_microusd |

## Analytics
| Table | Key columns |
|---|---|
| complaints | district_code, route_code, account_id null, received_at, channel, text |
| complaint_labels | complaint_id, category, cluster_id, confidence, run_id |
| complaint_clusters | run_id, label, size, example_ids |
| complaint_spikes | run_id, district_code, route_code, category, week_start, observed, baseline, score, likely_cause, recommendation |
| analytics_runs | started_at, params jsonb, quality jsonb |

Database role `analytics_job`: SELECT on complaints, districts, service_alerts, holidays and accounts; SELECT/INSERT/DELETE on the other analytics tables only.
Index kb_chunks.embedding with HNSW cosine.
