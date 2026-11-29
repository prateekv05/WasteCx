# PRD: Complaint intelligence (project 2)

## Goal
Show managers which problems are rising, where, and what to check first.

## Pipeline (`analytics/`, Python, batch)
1. Load complaints; normalize; flag duplicates.
2. Classify category with an LLM using structured output; cache by text hash in a local file (not the database).
3. Embed and cluster within category (scikit-learn HDBSCAN); name clusters.
4. Weekly counts (ISO weeks starting Monday; drop a trailing partial week) by district, route, category,
   and by district and category (route null). Spike if observed >= 10 and
   observed > baseline + 3 * sqrt(max(baseline, 1)); baseline = mean of previous 8 weeks.
5. For each spike: weekday concentration, address spread, related alerts, holiday proximity.
6. Label likely cause: service, communication or unclear, with evidence.
7. Priority = affected accounts x severity (missed 3, billing 3, container 2, schedule 1, other 1).
8. Write results to analytics tables in one transaction.

## Quality
- Hand-label 200 complaints; report precision and recall per category; target macro F1 >= 0.85.
- Compare spikes with ground truth after the run: both planted signals found, list false alarms.
- Recommendations are suggestions for a person, worded as hypotheses.

## Dashboard (`/manager/intelligence`)
Trend by category, district filter, cluster list with examples, spike cards with evidence and next check,
run date and quality scores.
