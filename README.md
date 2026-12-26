# AI Observability Lab

A Sentry comparison across four applications with different work boundaries: HumanLayer agent runs, Docgrity editor scans, Project Haven prediction stages, and PaceMate real-time speech analysis.

## Rolling-window evidence

The metrics-and-spans snapshot below was captured at **2026-12-26 02:38:24 UTC** for the rolling previous 24 hours. Exact bounded workload results are recorded separately in [the workload log](experiments/workloads.json); the historical small-run snapshot is preserved unchanged.

| Application | Rolling 24-hour Sentry result | What it means |
|---|---|---|
| HumanLayer | 103 agent spans, 102 model-call spans, 101 tool spans; model-span aggregates reported 109,630 input and 102,230 output tokens. | The broad custom-metric query returned one AI-request observation, not the 100-call workload count. The exact workload has 100 model spans and separate provider-reported usage. |
| Docgrity for VS Code | 205 scan spans, 204 custom operation increments, 406 findings, 1,117 documents, 1,015 candidate pairs. Span p95: 80.018936 ms ($n=205$); metric p95: 76.21037 ms ($n=204$). | The Sentry datasets are separate, so the counts differ. The exact 100-scan run was deterministic no-agent mode; it made no model calls. |
| Project Haven | Spans: 100 prediction, 102 FFDI, and 100 XGBoost. Operation metrics: 100 fire predictions, 103 FFDI calculations, 100 XGBoost predictions, and one briefing workflow. | Haven p95 values are grouped by operation and are not combined. The exact weather run returned 100 HTTP 202 responses and 100 spans for each prediction stage. |
| PaceMate | 102 provider attempts, all 102 marked `internal_error`; 102 fallbacks; 101 speech-analysis operation metric samples. | The provider p95 is failed-connection time, not inference time. The exact run completed 100 application calls through the rule-based fallback while all 100 provider attempts failed. |

See [the rolling-window record](results/rolling-24h-2026-12-26.json) for exact query metadata and all returned summaries. Rolling totals include independent workload and smoke/control activity; they are not isolated workload counts. No production traffic, comparative quality, cost, or reliability claim is made.

A follow-up spans-only capture at **2026-12-26 07:14:44 UTC** adds Sentry-native failure rates/counts, p50/p95 latency, and safe error categories. It confirms the PaceMate provider failures split into 98 timeouts, 2 HTTP 500s, and 2 request errors while the outer fallback workflow succeeded; see [the advanced trace snapshot](results/advanced-trace-insights-2026-12-26.json). This is still a rolling window, not an isolated workload result. Since that capture, PaceMate was changed to retry one HTTP 5xx once after 100 ms; a new bounded workload is needed to verify the behavior.

## Dashboard

The dashboard queries Sentry's metrics and spans datasets independently. If a custom metric series is absent, a matching span aggregate can fill the card with an explicit **Sentry spans** source label; it is never passed off as a custom metric. Span evidence includes Sentry's native failure aggregates, p50/p95 latency, and safe operation/error dimensions; missing data remains distinct from measured zero. Sentry credentials never reach the browser.

The **local dashboard** also has an explicit, per-issue Seer root-cause action. It loads only allowlisted issue metadata, requires confirmation before asking Seer to analyze an issue, renders the returned analysis as plain text, and does not store it. It calls `sentry issue explain` only; it does not start a Seer fix plan, generate code, or open a pull request. Issue context is sent to Sentry Seer when the user confirms. As of **2026-12-26**, the four projects returned no issue groups or error events and had no Seer repository mappings, so no Seer analysis has been run yet. Connecting each GitHub repository and obtaining a real issue are prerequisites for a source-grounded Seer investigation. The public Vercel API remains aggregate-only and does not expose issue or Seer actions.

**Session Replay is not instrumented yet.** The safest candidate is a dedicated HumanLayer synthetic-only browser journey; PaceMate's speech/transcript UI is intentionally excluded from Replay until a separate privacy review and strict opt-in controls are in place.

### Local

1. Authenticate the Sentry CLI at `$HOME/.local/bin/sentry` for organization `org-e1` and access to all four projects. Set `SENTRY_CLI_PATH` if it is installed elsewhere.
2. Run `npm run dashboard`.
3. Open `http://127.0.0.1:4173`; select a range or refresh.
4. With the dashboard running, run `npm run capture:screenshots` from another terminal to refresh the Playwright PNGs used in [the challenge write-up](blog.md). This uses the installed Chrome browser.

### Public Vercel dashboard and API

The live dashboard is available at [ai-observability-lab.vercel.app](https://ai-observability-lab.vercel.app/). It serves a static frontend and a Vercel API that queries the same allowlisted Sentry aggregates; `/api/health` is a no-secret status endpoint. Only aggregate metrics and span evidence are returned—raw event payloads and the Sentry token are not exposed to the browser.

Vercel uses the repository root (`./`), the `Other` framework preset, `npm run build`, and `dist` (the build command and output directory are also pinned in `vercel.json`). The API requires a least-privilege, read-only service-account token in the server-side `SENTRY_AUTH_TOKEN` environment variable. Configure it for Production and, if used, Preview. Never place it in browser settings or source control.

The [native Sentry business dashboard](https://org-e1.sentry.io/dashboard/7013500/) is an organization dashboard and requires Sentry access; it is not public.

## Evidence and safety

- [Methodology](docs/methodology.md) defines the shared metric contract, query rules, evidence classes, and comparability limits.
- [Workloads](experiments/workloads.json) separates the earlier small runs from exact 100-workload windows and records their Sentry observations.
- [Exact workload result](results/exact-workloads-2026-12-26.json), [rolling snapshot](results/rolling-24h-2026-12-26.json), and [historical snapshot](results/synthetic-live-2026-12-26.json) preserve distinct captures without overwriting history.
- [Model/agent comparison pilots](results/model-comparison-pilots-2026-12-26.json) record six verified one-call synthetic runs separately from the 100-workload captures. Their single-sample latency values demonstrate instrumentation only; they are not a performance comparison.
- [Advanced trace snapshot](results/advanced-trace-insights-2026-12-26.json) records the follow-up rolling-window failure, latency, and safe error-category aggregates.
- [Result schema](results/schema.json) describes custom metrics, per-operation aggregates, span breakdowns, and sample counts.
- [Challenge write-up](blog.md) compares how each architecture changes what Sentry can measure.

Use only synthetic inputs. Never send private documents, speech, emergency-response data, prompts, outputs, or identifiers to Sentry. Record provider usage only when the provider reports it; do not infer tokens or cost. Keep app-quality measurements separate from operational telemetry.

## Checks

Run `npm run check` for syntax, focused dashboard/API tests, and JSON parsing. Run `npm run build` to verify the Vercel static output. Application-repository tests are local harness evidence, not proof of remote Sentry delivery.
