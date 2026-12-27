# Experiment methodology

## Research question

How does Sentry expose operational behavior across an agent framework, a VS Code extension, a service/prediction workflow, and a real-time speech application—and which measures become missing or incomparable at those boundaries?

## Evidence classes

Keep evidence types separate:

1. **Sentry live evidence** — real Explore aggregate rows returned for the project and stated UTC window. Configuring a DSN or passing a local SDK test is not proof of remote delivery.
2. **Harness evidence** — actual bounded app/harness execution, including the requested/completed call count and HTTP/application outcome. It proves what the harness ran, not what Sentry indexed.
3. **Application-quality evidence** — correctness, precision, recall, or fallback quality. This is not a Sentry operational metric.

The exact run windows and their independent Sentry queries are in [workloads.json](../experiments/workloads.json). The metrics-and-spans rolling capture, taken at **2026-12-26 02:38:24.449 UTC**, is in [rolling-24h-2026-12-26.json](../results/rolling-24h-2026-12-26.json); the later spans-only capture at **2026-12-26 07:14:44 UTC** is in [advanced-trace-insights-2026-12-26.json](../results/advanced-trace-insights-2026-12-26.json). These are separate records: never use rolling totals as exact workload counts. Historical snapshots remain unchanged.

Never convert fixture values, expected values, absent rows, or query errors into observations. Preserve `null` and the reason a value is missing.

## Shared metric contract

| Metric | Type | Meaning | Required attributes |
|---|---|---|---|
| `aobs.ai.requests` | counter | One actual provider attempt; retries count as separate attempts | `app`, `operation`, `status`; `provider` when known |
| `aobs.ai.request.duration` | distribution, milliseconds | One provider-attempt duration; p95 is shown with the sample count | `app`, `operation`, `status`; `provider` when known |
| `aobs.ai.tokens` | counter | Provider-reported input/output total, split by `token_type` | `app`, `operation`, `provider`, `token_type` |
| `aobs.ai.retries` | counter | A retry actually scheduled after a failed provider attempt | `app`, `operation`, `provider`, `status` |
| `aobs.operations` | counter | Named non-provider or whole-operation observation | `app`, `operation`, `status` |
| `aobs.operation.duration` | distribution, milliseconds | Duration of a named application operation | `app`, `operation`, `status` |
| `aobs.fallbacks` | counter | An actual fallback selected by application logic | `app`, `operation`, `fallback_type` |

Only fixed, low-cardinality labels are allowed. IDs, postcodes, coordinates, prompts, documents, speech, model outputs, paths, bodies, and raw exception text are prohibited. Provider-reported token counts are kept distinct from estimates; no tokens or costs are inferred.

## Query and aggregation rules

- Sentry metrics use the `tracemetrics` dataset; spans use the `spans` dataset. Query them separately. Their counts, statuses, and p95s need not match.
- Scope each query to its explicit project and fixed application/operation filter. Do not require `sentry.environment` on custom metrics where the application does not emit that dimension.
- Additive counters may be summed across their valid groups. Never sum or average p95 values across groups. Haven p95s remain per operation.
- A missing series is `no-data`, not numeric zero. A query failure is `unavailable`. `not-instrumented` means behavior exists but lacks instrumentation; `not-applicable` means the measured code path has no such behavior.
- When a primary custom metric is absent, a project may expose a corresponding Sentry span aggregate as a separately labeled alternate source. Only an explicit zero-count query may render as zero; the dashboard never substitutes span evidence into the custom metric record.
- Store the actual sample count for every distribution. The dashboard marks p95 with fewer than 100 samples as underpowered; 100 is a reporting guard, not a confidence guarantee.
- Rolling windows can include workload, smoke, and control activity. Exact workload records require their own explicit UTC range and matching harness record.

## Sentry trace insights

- Query Sentry's spans dataset for `count()`, `failure_count()`, `failure_rate()`, `p50(span.duration)`, and `p95(span.duration)` at the same operation grouping. Sentry's `failure_rate()` value is on a 0-to-1 scale; the UI converts it to a percentage and keeps `failure_count()` visible as the numerator.
- Aggregate failure rates by summing counts and failures, not by averaging group percentages. Keep each span operation, error type, and status-code category separate; unknown labels are replaced with a fixed fallback before returning data.
- Use p50 and p95 to show the distribution's center and tail, but do not combine latency groups or claim that a faster span represents a faster end-to-end user journey.
- Query GenAI spans only where the app instruments an actual provider call. Docgrity's no-agent scan and Haven's FFDI/XGBoost prediction path are expected to have no GenAI spans.
- PaceMate's provider span and outer analysis span answer different questions: a provider failure can coexist with a successful rule-based fallback. The current backend retries an HTTP 5xx once after 100 ms, records each attempt as a separate span, and still falls back after a failed retry. Report the two boundaries separately.
- The [advanced trace snapshot](../results/advanced-trace-insights-2026-12-26.json) is a fresh rolling-window record; it does not replace the exact workload snapshots or include custom metric queries.

## Issue debugging with Sentry Seer

- The local dashboard and optional public Seer routes are separate from the aggregate metrics API. Both list unresolved issue metadata only for the four fixed projects and start analysis only after a user selects an issue and confirms the action.
- The local CLI and public API explicitly send `step: root_cause` and `stopping_point: root_cause`, then poll the asynchronous Seer state. They do not request a solution or code changes and do not open pull requests. The browser displays only bounded root-cause descriptions as plain text; the dashboard does not persist or log the result.
- Local issue IDs must have been returned by the latest allowlisted issue-list request. Public requests have no dashboard login; they re-verify the numeric issue ID, short ID, project, and unresolved state against Sentry before starting. Any visitor can request analysis through the one configured Sentry identity, limited to the four allowlisted projects.
- Sentry may process the selected issue context in Seer. Users must review whether that issue is appropriate for AI analysis before confirming; the dashboard's aggregate-only guarantee does not apply to an explicitly selected Seer analysis.
- Repository status is read from Sentry's Seer-connected-repositories endpoint; it is not a check for source-map or code-mapping configuration. Source-grounded analysis needs a real Sentry issue and a repository connected to Seer. As of **2026-12-26**, the four projects returned no issue groups and no error events in the checked window, and the repository endpoint returned an empty list for each. No Seer analysis or code fix is claimed.
- Public routes remain disabled until the personal user token is configured in Vercel. The live deployment health check on **2026-12-27** reported the token as configured; that check does not verify scopes, paid-plan entitlement, or a successful Seer run. The user's Free plan does not include Seer, and the empty issue lists mean no real analysis has been attempted. No Seer diagnosis is claimed.
- Session Replay is not yet instrumented in these app frontends. Do not equate aggregate spans with a replay. Any future Replay pilot must use an explicitly synthetic browser journey, consent and masking controls, and a separate privacy review; speech/transcript screens are excluded by default.

## Model-comparison pilot evidence

Six one-call runs exercised different HumanLayer agent roles, Project Haven's grant-research GenAI route, and PaceMate's speech-analysis GenAI route. The separate [pilot result snapshot](../results/model-comparison-pilots-2026-12-26.json) and `modelComparisonPilots` array in [workloads.json](../experiments/workloads.json) preserve exact UTC windows and returned aggregate evidence without changing the historical 100-workload captures.

Every pilot has a sample count of one. Its p95 is that single observed duration, retained to demonstrate that model/agent spans and provider-reported token counts flow through Sentry. These workloads differ in app boundary, prompt, task, and agent role; they do not form a controlled model comparison. They cannot establish relative speed, quality, cost, or Sentry overhead. Token totals are provider-reported usage, not quality or cost measures. Prompts and generated content were not queried or retained.

## Bounded workload evidence

All workloads used synthetic inputs and real application paths. The verified 100-workload windows are not time-aligned:

| Project | Harness run | Sentry evidence and caveat |
|---|---|---|
| HumanLayer | 100 security-agent invocations with Ollama `gemma2:2b`, concurrency 4 | 100 `agent`, 100 `ai_client`, and 100 `tool` spans; 108,542 input and 101,227 output tokens reported on model spans. The exact-window custom `aobs.ai.requests` metric query returned no series. |
| Docgrity for VS Code | 100 successful no-agent scans in the real extension host; 700 documents, 500 candidate pairs, 200 findings; no model calls | 100 successful scan spans and 100 scan-operation metric increments in the one-minute query window. `vscode.lm` token usage is unavailable and was not needed for this no-agent run. |
| Project Haven | 100 real prediction-service `POST /weather` requests, all HTTP 202 | 100 each of prediction, FFDI, and XGBoost spans; all three failure rates were zero. Metrics were grouped by operation. This is conventional FFDI/XGBoost, not GenAI; the fallback path was not selected. |
| PaceMate | 100 real speech-analysis calls; all 100 application calls returned through fallback | 100 provider spans were `internal_error`, 100 analysis spans were `ok`, and 100 fallbacks were recorded. Provider p95 is failed-connection time, not inference latency. No token metric or span usage total was returned. This historical run predates the bounded HTTP 5xx retry; no post-change remote workload has verified retry recovery. |

Per-operation p95s, timestamps, query filters, and details are in [workloads.json](../experiments/workloads.json). The two-minute Docgrity neighborhood contains additional scans adjacent to the verified one-minute workload; do not attribute that broader count to the 100-run harness.

## Application-specific limits

- **HumanLayer:** model and agent spans can be present without corresponding custom metrics. The metrics query that required `sentry.environment:development` hid series because that dimension was not emitted on those metrics. Provider-reported usage is available from the exact model-span aggregate.
- **Docgrity:** the extension host is the execution boundary. `vscode.lm` does not expose provider token usage. A deterministic no-agent scan is not an AI request.
- **Project Haven:** the prediction operation emits `haven.prediction`, `haven.ffdi`, and `haven.ml.inference`; FFDI is deterministic and XGBoost is conventional ML. The custom operation metric groups multiple operation names, so p95s must stay per-operation. Metrics may have no environment dimension.
- **PaceMate:** the application-level fallback can complete successfully while the local Ollama attempt fails. The current backend retries provider HTTP 5xx responses once after 100 ms; each attempt has its own span, and a failed retry still falls back. Provider attempt duration and overall analysis duration are different signals; on the recorded 100-call run, the provider p95 reflects failed connection time. That historical run predates the retry change, which has not yet been verified by a post-change remote workload.
- **All projects:** provider tokenization/model capabilities differ. Token totals are not comparable measures of quality or cost. No production traffic or user content is included.

## Privacy and serving model

The local dashboard runs the authenticated Sentry CLI server-side on `127.0.0.1`. Its Seer routes are limited to that local server and protected by same-origin checks; they never accept arbitrary organization, project, issue, or CLI parameters from the browser. The Vercel aggregate API uses a server-only read-only `SENTRY_AUTH_TOKEN`, a fixed organization/Sentry endpoint, an allowlist of projects and datasets, and aggregate-only response fields. Optional Vercel Seer routes use a separate user-authenticated `SENTRY_SEER_USER_TOKEN` and have no dashboard login. Anyone can call the allowlisted issue-list and root-cause endpoints; all requests act as the same Sentry user. The origin check is a browser/CSRF safeguard, not user authentication or an API access gate. Never expose tokens or DSNs in browser code, source control, or this record. A deployment URL is not evidence that the Sentry query or application instrumentation is correct; retain the captured query and workload evidence separately.

## Reproduction

Run `npm run check` for syntax checks, focused tests, and JSON parsing. Run `npm run build` to generate `dist/` for the Vercel static site and root `api/` functions. For live local queries, authenticate the Sentry CLI, start `npm run dashboard`, and open `http://127.0.0.1:4173`. Select a period or refresh for a fresh query. The UI renders explicit no-data/unavailable states and never inserts synthetic values. `npm run capture:screenshots` captures the Seer readiness panel before any issue metadata is requested.
