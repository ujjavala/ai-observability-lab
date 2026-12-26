# Results

## Earlier rolling snapshot — captured 2026-12-26 02:38:24.449 UTC

The [machine-readable record](rolling-24h-2026-12-26.json) contains the live Explore aggregates, exact query filters, sample counts, separate metric/span rows, and limitations. This is a relative previous-24-hour window, not a set of isolated runs.

| Application | Rolling Sentry aggregates | Interpretation |
|---|---|---|
| HumanLayer | 103 agent spans, 102 provider model-call spans, 101 tool spans; model spans reported 109,630 input and 102,230 output tokens. The `aobs.ai.requests` metric query returned 1. | The one metric observation is unrelated to the 100-call workload count; use the exact-window span record for that run. No custom token-metric series was returned. |
| Docgrity for VS Code | 205 scan spans, 406 findings, 1,117 documents, 1,015 candidate pairs; 204 scan operation-metric increments. Span p95 80.018936 ms ($n=205$); metric p95 76.21037 ms ($n=204$). | Metric and span counts differ because they are separate Sentry datasets. The exact no-agent workload is recorded separately. |
| Project Haven | Spans: 100 prediction, 102 FFDI, 100 XGBoost. Operation metrics: 100 fire predictions, 103 FFDI calculations, 100 XGBoost predictions, and one briefing workflow. | P95s are grouped by operation. Do not combine them into one latency. The rolling period includes the exact weather workload plus separate activity. |
| PaceMate | 102 provider attempts, 102 failed provider spans, 102 fallbacks, and 101 whole-operation metric samples. | The provider p95 (about 2,004 ms) is failed-connection time, not model inference latency. The exact 100-call run is documented separately. |

No missing values are treated as zero. HumanLayer span token totals are provider-reported; Docgrity has no token exposure through `vscode.lm`; PaceMate's latest rolling query returned no token total. Haven's prediction path is deterministic FFDI plus conventional XGBoost, not GenAI.

## Advanced trace capture — captured 2026-12-26 07:14:44 UTC

The [advanced span snapshot](advanced-trace-insights-2026-12-26.json) queries Sentry's native `failure_rate()` and `failure_count()` together with p50/p95 latency and allowlisted error/operation dimensions. In the rolling window, Docgrity and Haven's measured deterministic paths had zero reported failures; HumanLayer's agent/model/tool span groups also had zero reported failures. PaceMate's 102 provider attempts were all failed (98 timeouts, 2 HTTP 500s, 2 request errors), while 102 outer operations succeeded through the rule-based fallback. The HTTP 500 and request errors remain unexplained.

This is a new rolling-window capture, not a rewrite of the exact 100-workload records above. The dashboard labels p95 values with the span sample count and marks counts under 100 as underpowered.

## Model/agent comparison pilots — captured 2026-12-26 10:18:31 UTC

The separate [pilot snapshot](model-comparison-pilots-2026-12-26.json) contains six one-call synthetic runs: three HumanLayer agent-role/model calls, two Project Haven grant-research model calls, and one PaceMate speech-analysis call. Each record includes its exact UTC query window, harness status, Sentry span/metric counts, provider-reported token totals where available, and caveats. The `modelComparisonPilots` array in [the workload log](../experiments/workloads.json) points to this snapshot. Earlier exact 100-workload records remain unchanged.

These are instrumentation pilots, not a benchmark. Each latency p95 is one observation; app routes, prompts, agent roles, and task boundaries differ. They cannot establish a model-speed, quality, cost, or Sentry-overhead comparison. No prompts, transcripts, or generated content were captured.

## Seer issue readiness — checked 2026-12-26

For `humanlayer`, `docgrity-vscode`, `project-haven`, and `pacemate`, the Sentry CLI returned no issue groups in the queried 90-day window; the corresponding Sentry Explore error-event aggregate query returned `count() = 0`. Each project's Seer repository-mapping endpoint returned an empty list. No issue was sent to Seer and no fix is claimed. The local dashboard now has an explicit, root-cause-only Seer action for a future real issue; it does not generate code changes or pull requests. The public Vercel API remains aggregate-only.

## Exact bounded workloads

The four independent 100-workload windows, harness outcomes, and exact Explore results are recorded in [workloads.json](../experiments/workloads.json) and the [machine-readable exact-window record](exact-workloads-2026-12-26.json). Highlights:

- **HumanLayer:** 100 successful security-agent/model/tool spans; the model spans reported 108,542 input and 101,227 output tokens. The exact-window `aobs.ai.requests` metric query returned no series.
- **Docgrity:** 100 successful no-agent scans, 700 documents, 500 candidate pairs, and 200 findings in the harness; Explore returned 100 scan spans and 100 operation metric increments for the verified one-minute window.
- **Project Haven:** 100 `POST /weather` responses with HTTP 202; Explore returned 100 spans for each of prediction, FFDI, and XGBoost, with zero stage failure rates. Per-operation p95s remain separate.
- **PaceMate:** 100 application calls completed through fallback; all 100 provider attempts failed, all 100 outer analysis spans completed, and 100 fallbacks were recorded. No Sentry token-usage value was returned.

These are not aligned windows or comparable task units. PaceMate's application-level success does not mean the provider succeeded. Docgrity made no model calls. Sentry metric and span counts are recorded independently from the harness counts.

## Preserved history

[synthetic-live-2026-12-26.json](synthetic-live-2026-12-26.json) preserves the older small-run window from 2026-12-24 16:58 to 2026-12-25 16:58 UTC; it has not been overwritten by the larger workloads. [synthetic-live-2026-12-25.json](synthetic-live-2026-12-25.json) is also retained as historical evidence.

## Interpretation rules

The [schema](schema.json) describes exact UTC windows, rolling snapshots, metrics, operation-grouped p95s, span breakdowns, failure-rate/count aggregates, and sample counts. Keep these states distinct:

- `observed`: a non-null Sentry value was returned.
- `zero-observed`: Sentry explicitly returned numeric zero for a present series.
- `no-data`: no series/value was returned for the requested query.
- `unavailable`: the query failed or the API cannot expose the measurement.
- `not-instrumented`: the behavior exists but is not instrumented.
- `not-applicable`: the measured path has no such behavior, such as retries on a path with no retry loop.

Every p95 requires a sample count. A count of 100 or more is only the dashboard reporting guard; it does not prove representativeness or statistical confidence. Never combine grouped p95s or infer cost from token counts.

Never include DSNs, auth tokens, event payloads, prompts, model output, documents, transcripts, or user identifiers in result files.
