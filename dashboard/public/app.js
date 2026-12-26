const projectsRoot = document.querySelector('#projects');
const notice = document.querySelector('#notice');
const periodSelect = document.querySelector('#period');
const refreshButton = document.querySelector('#refresh');
const updatedAt = document.querySelector('#updated-at');
const sourceState = document.querySelector('#source-state');
const seerSection = document.querySelector('#seer-section');
const seerAccessForm = document.querySelector('#seer-access-form');
const seerAccessLabel = document.querySelector('#seer-access-label');
const seerAccessInput = document.querySelector('#seer-access-key');
const seerLoadButton = document.querySelector('#seer-load');
const seerLockButton = document.querySelector('#seer-lock');
const seerStatus = document.querySelector('#seer-status');
const seerProjectsRoot = document.querySelector('#seer-projects');
const seerAnalysis = document.querySelector('#seer-analysis');
const seerAnalysisOutput = document.querySelector('#seer-analysis-output');
const seerAnalysisClose = document.querySelector('#seer-analysis-close');
const seerAnalysisRefresh = document.querySelector('#seer-analysis-refresh');
const filterEmpty = document.querySelector('#filter-empty');
const allProjectCount = document.querySelector('#all-project-count');
const attentionProjectCount = document.querySelector('#attention-project-count');
const projectFilterButtons = [...document.querySelectorAll('[data-project-filter]')];
const MIN_P95_SAMPLES = 100;
let activeProjectFilter = 'all';
let seerAccessKey = '';
let seerAccessRequired = false;
let activeSeerIssue = null;
let activeSeerButton = null;
const SEER_STATUS_POLL_MS = 10_000;
const SEER_STATUS_POLL_ATTEMPTS = 12;

const ICON_PATHS = Object.freeze({
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  gauge: '<path d="M12 14 16 10"/><path d="M20.2 16a9 9 0 1 0-16.4 0"/><path d="M4.5 18h15"/><circle cx="12" cy="14" r="1"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 1.5M9 2h6m-3 0v3"/>',
  tokens: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/>',
  retry: '<path d="M20 7v5h-5"/><path d="M19 12a7 7 0 0 0-12-4L5 10M4 17v-5h5"/><path d="M5 12a7 7 0 0 0 12 4l2-2"/>',
  shield: '<path d="M12 3 4.5 6v5.5c0 4.4 3.2 7.6 7.5 9.5 4.3-1.9 7.5-5.1 7.5-9.5V6L12 3Z"/><path d="m9 12 2 2 4-4"/>',
  network: '<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-4h12v4"/>',
  scan: '<path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2M4 12h16"/>',
  fire: '<path d="M12 22c4.4 0 7-2.7 7-6.3 0-2.3-1.2-4.1-3.4-6.7-.2 2.2-1.5 3.4-2.7 3.7C13.7 9 11.6 5.8 8.3 3 8.8 7.5 5 9.8 5 14.8 5 19 7.8 22 12 22Z"/><path d="M12 22c-1.5-.8-2.2-2-2.2-3.4 0-1.2.7-2.3 2-3.7.1 1.1.7 1.8 1.5 2.1"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8"/>',
  alert: '<path d="M10.3 4.3 2.8 17.2A2 2 0 0 0 4.5 20h15a2 2 0 0 0 1.7-2.8L13.7 4.3a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4m0 3h.01"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
});

const PROJECT_ICONS = Object.freeze({
  humanlayer: 'network',
  'docgrity-vscode': 'scan',
  'project-haven': 'fire',
  pacemate: 'mic',
});

function iconMarkup(name, className = '') {
  const iconClass = className ? ` class="${className}"` : '';
  return `<svg${iconClass} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICON_PATHS[name] ?? ICON_PATHS.activity}</svg>`;
}

const METRICS = [
  { key: 'aiRequests', label: 'AI request attempts', icon: 'activity', format: (value) => formatInteger(value) },
  { key: 'p95DurationMs', label: 'p95 AI latency', icon: 'gauge', format: (value) => `${formatNumber(value, 1)} ms` },
  { key: 'operations', label: 'Operations', icon: 'layers', format: (value) => formatInteger(value) },
  { key: 'p95OperationDurationMs', label: 'p95 operation duration', icon: 'timer', format: (value) => `${formatNumber(value, 1)} ms` },
  { key: 'reportedTokens', label: 'Reported tokens', icon: 'tokens', format: (value) => formatInteger(value) },
  { key: 'retries', label: 'Retries', icon: 'retry', format: (value) => formatInteger(value) },
  { key: 'fallbacks', label: 'Fallbacks', icon: 'shield', format: (value) => formatInteger(value) },
];

function formatInteger(value) {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(value);
}

function formatNumber(value, maximumFractionDigits = 2) {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits }).format(value);
}

function formatDuration(value) {
  return `${formatNumber(value, value < 1 ? 3 : 1)} ms`;
}

function emptyValue(project, metric) {
  if (metric.key === 'reportedTokens' && project.tokenAvailability === 'unavailable') {
    return 'Unavailable';
  }
  if (project.metricStatus === 'unavailable') return 'Query unavailable';
  if (project.spanMetricEvidenceStatus?.[metric.key] === 'unavailable') return 'Query unavailable';
  if (
    ['aiRequests', 'p95DurationMs', 'reportedTokens'].includes(metric.key) &&
    project.spanEvidence?.status === 'observed' &&
    project.spanEvidence?.modelActivity?.status === 'no-data'
  ) {
    return 'No GenAI spans';
  }
  if (
    metric.key === 'reportedTokens' &&
    project.tokenAvailability === 'reported-only' &&
    project.spanEvidence?.modelActivity?.status === 'observed'
  ) {
    return 'Not reported';
  }
  if (project.spanMetricEvidenceStatus?.[metric.key] === 'no-data') {
    if (metric.key === 'retries') return 'No retry evidence';
    return 'No supplemental span data';
  }
  if (
    (metric.key === 'operations' || metric.key === 'p95OperationDurationMs') &&
    project.operations === 'not-instrumented'
  ) {
    return 'Not instrumented';
  }
  if (
    (metric.key === 'operations' || metric.key === 'p95OperationDurationMs') &&
    project.operations === 'not-applicable'
  ) {
    return 'Not applicable';
  }
  if (metric.key === 'retries' && project.retries === 'not-instrumented') {
    return 'Not instrumented';
  }
  if (metric.key === 'retries' && project.retries === 'not-applicable') {
    return 'Not applicable';
  }
  if (metric.key === 'fallbacks' && project.fallbacks === 'not-instrumented') {
    return 'Not instrumented';
  }
  if (metric.key === 'fallbacks' && project.fallbacks === 'not-applicable') {
    return 'Not applicable';
  }
  if (project.spanEvidence?.status === 'observed') {
    return 'No matching series';
  }
  return project.status === 'unavailable' ? 'Unavailable' : 'No data';
}

function metricDescription(project, metric) {
  const hasMetricValue = typeof project.metrics?.[metric.key] === 'number' && Number.isFinite(project.metrics[metric.key]);
  const spanMetric = project.spanMetricEvidence?.[metric.key];
  const useSpanMetric = Number.isFinite(spanMetric?.value) && (!hasMetricValue || spanMetric.preferred === true);
  if (metric.key === 'reportedTokens' && project.tokenAvailability === 'unavailable') {
    return project.tokenCaveat ?? 'Provider token usage is unavailable on this path.';
  }
  if (useSpanMetric) {
    const queryNote = project.metricStatus === 'unavailable'
      ? ' The custom metric query was unavailable.'
      : '';
    const metricNote = hasMetricValue && spanMetric.preferred === true
      ? ` The custom metric query separately returned ${formatInteger(project.metrics[metric.key])}.`
      : '';
    return `${spanMetric.description ?? spanMetric.detail ?? 'This value is derived from Sentry spans.'}${metricNote}${queryNote}`;
  }
  if (!hasMetricValue && project.spanMetricEvidenceStatus?.[metric.key] === 'unavailable') {
    return 'The supplemental Sentry spans query was unavailable; no value was substituted.';
  }
  if (!hasMetricValue && project.spanMetricEvidenceStatus?.[metric.key] === 'no-data') {
    if (metric.key === 'retries') {
      return 'No retry metric series or usable typed attempt-tag span aggregate was returned for this window; no zero is inferred.';
    }
    return 'No supplemental Sentry span aggregate was returned for this signal; no zero was inferred.';
  }
  if (project.metricStatus === 'unavailable') {
    return project.metricError ?? 'Metric query unavailable; no value was substituted.';
  }
  if (
    !hasMetricValue &&
    ['aiRequests', 'p95DurationMs', 'reportedTokens'].includes(metric.key) &&
    project.spanEvidence?.status === 'observed' &&
    project.spanEvidence?.modelActivity?.status === 'no-data'
  ) {
    return project.spanEvidence.modelActivity.note ?? 'No GenAI model spans were returned for this project and window.';
  }
  if (metric.key === 'reportedTokens') return project.tokenCaveat ?? project.caveat;
  if (metric.key === 'retries' && project.retries === 'not-applicable') {
    return project.retryNote ?? 'No retry behavior exists on this measured path.';
  }
  if (metric.key === 'fallbacks' && project.fallbacks === 'not-applicable') {
    return project.fallbackNote ?? 'No fallback behavior exists on this measured path.';
  }
  if (
    metric.key === 'p95OperationDurationMs' &&
    project.p95OperationGrouped &&
    project.metricStatus !== 'unavailable' &&
    project.operationBreakdown?.length > 0
  ) {
    return 'Operation durations are grouped by capability; see the per-operation p95 and sample counts in the evidence table below.';
  }
  if (metric.key === 'p95DurationMs' && project.requestDurationCaveat) {
    return project.requestDurationCaveat;
  }
  if (metric.key === 'retries' && project.retries === 'not-instrumented') {
    return 'This application does not currently emit the shared retry metric.';
  }
  if (metric.key === 'fallbacks' && project.fallbacks === 'not-instrumented') {
    return 'This application does not currently emit the shared fallback metric.';
  }
  if (!hasMetricValue && project.spanEvidence?.status === 'observed') {
    return 'No matching custom metric series was returned for this signal. Span counts are not substituted for metric counts.';
  }
  if (metric.key === 'p95DurationMs' || metric.key === 'p95OperationDurationMs') {
    return `Sentry p95 is hidden below ${MIN_P95_SAMPLES} samples; the threshold is a reporting guard, not a statistical guarantee.`;
  }
  return project.error ?? 'Aggregate from the selected Sentry metrics window.';
}

function metricMarkup(project, metric) {
  const value = project.metrics?.[metric.key];
  const hasMetricValue = typeof value === 'number' && Number.isFinite(value);
  const spanMetric = project.spanMetricEvidence?.[metric.key];
  const useSpanMetric = Number.isFinite(spanMetric?.value) && (!hasMetricValue || spanMetric.preferred === true);
  const effectiveValue = useSpanMetric ? spanMetric.value : value;
  const isObserved = hasMetricValue || useSpanMetric;
  const isAiP95 = metric.key === 'p95DurationMs';
  const isOperationP95 = metric.key === 'p95OperationDurationMs';
  const sampleCount = useSpanMetric
    ? spanMetric.sampleCount
    : isAiP95
      ? project.metrics?.aiRequestSamples
      : isOperationP95
        ? project.metrics?.operationSamples
        : undefined;
  const isP95 = isAiP95 || isOperationP95;
  const isUnderpowered = isObserved && isP95 && (!Number.isInteger(sampleCount) || sampleCount < MIN_P95_SAMPLES);
  const display = isUnderpowered
    ? `Underpowered · n=${Number.isInteger(sampleCount) ? formatInteger(sampleCount) : 'unavailable'}`
    : isObserved
      ? `${metric.format(effectiveValue)}${isP95 ? ` · n=${formatInteger(sampleCount)}` : ''}`
      : emptyValue(project, metric);
  const title = metricDescription(project, metric);
  const groupedP95 =
    metric.key === 'p95OperationDurationMs' &&
    project.p95OperationGrouped &&
    project.metricStatus !== 'unavailable' &&
    project.operationBreakdown?.length > 0;
  const displayValue = groupedP95 ? 'See per-operation evidence' : display;
  const valueClass = isObserved && !isUnderpowered ? 'metric-value' : 'metric-value unavailable';
  return `
    <div class="metric" title="${escapeHtml(title)}">
      <p class="metric-label">${iconMarkup(metric.icon, 'metric-icon')}<span>${escapeHtml(metric.label)}</span></p>
      <p class="${valueClass}">${escapeHtml(displayValue)}</p>
      ${useSpanMetric ? `<p class="metric-origin">${escapeHtml(spanMetric.source ?? 'Sentry spans')} · ${escapeHtml(spanMetric.label ?? 'Span evidence')}</p>` : ''}
    </div>`;
}

function displaySignal(signal) {
  if (
    signal.isP95 &&
    (!Number.isInteger(signal.sampleCount) || signal.sampleCount < MIN_P95_SAMPLES)
  ) {
    const sample = Number.isInteger(signal.sampleCount)
      ? formatInteger(signal.sampleCount)
      : 'unavailable';
    return `Underpowered p95 · n=${sample}`;
  }
  const value = signal.unit === '%'
    ? `${formatNumber(signal.value, 1)}%${Number.isFinite(signal.failureCount) ? ` failed ${formatInteger(signal.failureCount)}` : ''}`
    : signal.unit === 'ms'
    ? formatDuration(signal.value)
    : `${formatInteger(signal.value)} ${signal.unit}`;
  const sample = Number.isInteger(signal.sampleCount) ? ` · n=${formatInteger(signal.sampleCount)}` : '';
  return `${value}${sample}`;
}

function evidenceRowMarkup(row) {
  const count = Number.isFinite(row.count) ? formatInteger(row.count) : 'No count';
  const sampleCount = Number.isInteger(row.sampleCount) ? ` · n=${formatInteger(row.sampleCount)}` : '';
  const hasP95 = Number.isFinite(row.durationP95Ms);
  const hasP50 = Number.isFinite(row.durationP50Ms);
  const hasEnoughSamples = Number.isInteger(row.sampleCount) && row.sampleCount >= MIN_P95_SAMPLES;
  const duration = hasP95 && hasEnoughSamples
    ? `${formatDuration(row.durationP95Ms)} p95${sampleCount}`
    : hasP95
      ? `Underpowered p95${sampleCount || ' · n=unavailable'}`
      : 'p95 unavailable';
  const median = hasP50 ? `${formatDuration(row.durationP50Ms)} p50` : '';
  const status = row.status && row.status !== 'unknown' ? ` · ${row.status}` : '';
  const failureRate = Number.isFinite(row.failureRate) ? ` (${formatNumber(row.failureRate, 1)}%)` : '';
  const failures = Number.isFinite(row.failureCount)
    ? ` · failed ${formatInteger(row.failureCount)}${failureRate}`
    : '';
  const httpStatus = Number.isInteger(row.httpStatus) ? ` · HTTP ${row.httpStatus}` : '';
  const failureStage = row.failureStage ? ` · ${row.failureStage}` : '';
  const scanStatus = row.scanStatus ? ` · scan ${row.scanStatus}` : '';
  const fallback = row.fallbackSelected ? ' · fallback selected' : '';
  const provider = row.provider ? ` · ${row.provider}` : '';
  const model = row.model ? ` / ${row.model}` : '';
  const timeout = Number.isFinite(row.timeoutMs) ? ` · timeout ${formatInteger(row.timeoutMs)} ms` : '';
  const rowState = Number.isFinite(row.failureCount) && row.failureCount > 0 ? 'error' : 'ok';
  const usage = Number.isFinite(row.inputTokens) || Number.isFinite(row.outputTokens)
    ? `<span class="evidence-usage">Input ${Number.isFinite(row.inputTokens) ? formatInteger(row.inputTokens) : '—'} · output ${Number.isFinite(row.outputTokens) ? formatInteger(row.outputTokens) : '—'} tokens</span>`
    : '';
  return `
    <div class="evidence-row" data-state="${rowState}">
      <div><span class="evidence-category">${escapeHtml(row.category)}</span><strong>${escapeHtml(row.label)}</strong></div>
      <span class="evidence-detail">${escapeHtml(count)}${escapeHtml(status)}${escapeHtml(failures)}${escapeHtml(httpStatus)}${escapeHtml(failureStage)}${escapeHtml(scanStatus)}${escapeHtml(fallback)}${escapeHtml(provider)}${escapeHtml(model)}${escapeHtml(timeout)}<br />${escapeHtml(median ? `${median} · ` : '')}${escapeHtml(duration)}</span>
      ${usage}
    </div>`;
}

function evidenceMarkup(project) {
  const evidence = project.spanEvidence ?? { status: 'no-data', signals: [], breakdown: [] };
  const stateLabel = {
    observed: 'Observed',
    'no-data': 'No rows in window',
    unavailable: 'Query unavailable',
  }[evidence.status] ?? 'Unknown';
  const signals = evidence.signals?.length
    ? `<div class="signal-grid">${evidence.signals.map((signal) => `
        <div class="signal-metric"><span>${escapeHtml(signal.label)}</span><strong>${escapeHtml(displaySignal(signal))}</strong></div>`).join('')}
      </div>`
    : `<p class="evidence-empty">${evidence.status === 'unavailable' ? escapeHtml(project.spanError ?? stateLabel) : 'No span rows were returned for this project and window.'}</p>`;
  const spanRows = evidence.breakdown?.length
    ? `<div class="evidence-list">${evidence.breakdown.map(evidenceRowMarkup).join('')}</div>`
    : '';
  const metricRows = project.operationBreakdown?.length
    ? `<div class="evidence-subsection"><h4>Custom operation metrics</h4><div class="evidence-list">${project.operationBreakdown.map(evidenceRowMarkup).join('')}</div></div>`
    : '';
  const notes = evidence.notes?.length
    ? evidence.notes
    : evidence.status === 'observed' && evidence.modelActivity?.status === 'no-data'
      ? [evidence.modelActivity.note]
      : [];
  const noteMarkup = notes.map((note) => `<p class="evidence-note">${escapeHtml(note)}</p>`).join('');
  return `
    <section class="evidence-block" aria-label="${escapeHtml(project.name)} span evidence">
      <details class="evidence-disclosure">
        <summary class="evidence-heading">
          <span class="evidence-heading-title">${iconMarkup('activity', 'evidence-title-icon')}Span evidence</span>
          <span class="evidence-heading-state"><span data-state="${escapeHtml(evidence.status)}">${escapeHtml(stateLabel)}</span>${iconMarkup('chevron', 'disclosure-chevron')}</span>
        </summary>
        <div class="evidence-content">
          ${signals}
          ${spanRows}
          ${noteMarkup}
          ${metricRows}
        </div>
      </details>
    </section>`;
}

function projectNeedsAttention(project) {
  const queryUnavailable =
    project.status === 'partial' ||
    project.status === 'unavailable' ||
    project.status === 'no-data' ||
    project.metricStatus === 'unavailable' ||
    project.spanEvidence?.status === 'unavailable' ||
    Object.values(project.spanMetricEvidenceStatus ?? {}).includes('unavailable');
  const hasObservedFailures = project.spanEvidence?.signals?.some((signal) => (
    signal.unit === '%' && Number.isFinite(signal.value) && signal.value > 0
  ));
  const retryEvidenceMissing =
    project.retries === 'instrumented' &&
    project.spanMetricEvidenceStatus?.retries === 'no-data' &&
    !Number.isFinite(project.metrics?.retries);

  return queryUnavailable || hasObservedFailures || retryEvidenceMissing;
}

function projectMarkup(project) {
  const statusLabel = {
    live: 'Live Sentry data',
    partial: 'Partial Sentry data',
    'no-data': 'No data in window',
    unavailable: 'Unavailable',
  }[project.status] ?? 'Unknown';
  const metricStateLabel = {
    observed: 'observed',
    'no-data': 'no metric series',
    unavailable: 'query unavailable',
  }[project.metricStatus] ?? 'unknown';
  const spanStateLabel = {
    observed: 'observed',
    'no-data': 'no span rows',
    unavailable: 'query unavailable',
  }[project.spanEvidence?.status] ?? 'unknown';
  const caveat = project.error ?? project.caveat;
  const needsAttention = projectNeedsAttention(project);
  const projectIcon = PROJECT_ICONS[project.slug] ?? 'activity';
  return `
    <article class="project-card" data-project="${escapeHtml(project.slug)}" data-state="${escapeHtml(project.status)}" data-attention="${needsAttention}">
      <div class="project-head">
        <div class="project-identity">
          <span class="project-avatar" data-project="${escapeHtml(project.slug)}">${iconMarkup(projectIcon, 'project-avatar-icon')}</span>
          <div>
            <h2 class="project-name">${escapeHtml(project.name)}</h2>
            <p class="project-shape">${escapeHtml(project.shape)}</p>
          </div>
        </div>
        <div class="project-badges">
          <span class="status" data-state="${escapeHtml(project.status)}">${escapeHtml(statusLabel)}</span>
          ${needsAttention ? `<span class="attention-badge" title="Observed failure or incomplete telemetry evidence">${iconMarkup('alert', 'attention-icon')}Review</span>` : ''}
        </div>
      </div>
      <p class="dataset-state">Metrics: ${escapeHtml(metricStateLabel)} <span aria-hidden="true">·</span> spans: ${escapeHtml(spanStateLabel)}</p>
      <div class="metric-grid" aria-label="${escapeHtml(project.name)} metrics">
        ${METRICS.map((metric) => metricMarkup(project, metric)).join('')}
      </div>
      ${evidenceMarkup(project)}
      <div class="card-foot">
        <p class="caveat">${escapeHtml(caveat)}</p>
        <span class="trace-link" title="Metrics are queried live from Sentry Explore">${escapeHtml(project.slug)}</span>
      </div>
    </article>`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function render(data) {
  projectsRoot.innerHTML = data.projects.map(projectMarkup).join('');
  allProjectCount.textContent = formatInteger(data.projects.length);
  attentionProjectCount.textContent = formatInteger(data.projects.filter(projectNeedsAttention).length);
  applyProjectFilter();
  const hasUnavailable = data.projects.some((project) => project.status === 'unavailable' || project.status === 'partial');
  const hasNoData = data.projects.some((project) => project.status === 'no-data');
  const hasLiveData = data.projects.some((project) => project.status === 'live' || project.status === 'partial');
  const allUnavailable = data.projects.length > 0 && data.projects.every((project) => project.status === 'unavailable');

  if (allUnavailable) {
    sourceState.dataset.state = 'unavailable';
    sourceState.lastElementChild.textContent = 'SENTRY UNAVAILABLE';
  } else if (hasUnavailable || hasNoData) {
    sourceState.dataset.state = 'no-data';
    sourceState.lastElementChild.textContent = hasLiveData ? 'PARTIAL SENTRY DATA' : 'NO DATA IN WINDOW';
  } else {
    sourceState.dataset.state = 'live';
    sourceState.lastElementChild.textContent = 'LIVE AGGREGATES + SPANS';
  }

  const hasQueryErrors = data.projects.some((project) =>
    project.metricStatus === 'unavailable' ||
    project.spanEvidence?.status === 'unavailable' ||
    Object.values(project.spanMetricEvidenceStatus ?? {}).includes('unavailable'));
  if (hasQueryErrors) {
    notice.textContent = 'One or more Sentry datasets could not be queried. Available metrics and spans remain visible; unavailable values are not substituted.';
    notice.hidden = false;
  } else if (hasNoData) {
    notice.textContent = 'No metrics or spans were returned for some projects in this time window. Missing data is not zero; metrics and spans are queried and reported separately.';
    notice.hidden = false;
  } else {
    notice.hidden = true;
  }

  const date = new Date(data.fetchedAt);
  updatedAt.textContent = `Updated ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })} · ${data.period}`;
}

function applyProjectFilter() {
  const cards = [...projectsRoot.querySelectorAll('.project-card')];
  let visibleCount = 0;
  for (const card of cards) {
    const show = activeProjectFilter === 'all' || card.dataset.attention === 'true';
    card.hidden = !show;
    if (show) visibleCount += 1;
  }
  filterEmpty.hidden = visibleCount > 0 || cards.length === 0;
  for (const button of projectFilterButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.projectFilter === activeProjectFilter));
  }
}

async function loadMetrics(force = false) {
  refreshButton.disabled = true;
  const refreshLabel = refreshButton.querySelector('span');
  if (refreshLabel) refreshLabel.textContent = 'Loading';
  try {
    const params = new URLSearchParams({ period: periodSelect.value });
    if (force) params.set('refresh', '1');
    const response = await fetch(`/api/metrics?${params}`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (!response.ok) throw new Error('Metrics request failed');
    render(await response.json());
  } catch {
    sourceState.dataset.state = 'unavailable';
    sourceState.lastElementChild.textContent = 'SENTRY UNAVAILABLE';
    notice.textContent = 'The local dashboard server could not return metrics. Check the server output; Sentry credentials are never sent to this page.';
    notice.hidden = false;
    updatedAt.textContent = 'Sentry data unavailable';
    allProjectCount.textContent = '0';
    attentionProjectCount.textContent = '0';
    filterEmpty.hidden = true;
    projectsRoot.innerHTML = '<div class="loading-card">No values loaded. No synthetic numbers are displayed.</div>';
  } finally {
    refreshButton.disabled = false;
    if (refreshLabel) refreshLabel.textContent = 'Refresh';
  }
}

function renderSeerOverview(data) {
  const projects = Array.isArray(data?.projects) ? data.projects : [];
  seerProjectsRoot.innerHTML = projects.map((project) => {
    const repositoriesLabel = {
      configured: 'Seer repository connected',
      missing: 'No Seer repository connected',
      unavailable: 'Seer repository status unavailable',
    }[project.seerRepositories] ?? 'Seer repository status not reported';
    const issues = Array.isArray(project.issues) ? project.issues : [];
    const issueContent = project.issueState !== 'observed'
      ? '<p class="seer-empty">Issue metadata is unavailable for this project.</p>'
      : issues.length === 0
        ? '<p class="seer-empty">No unresolved issue groups were returned.</p>'
        : `<div class="seer-issue-list">${issues.map((issue) => `
            <article class="seer-issue">
              <div class="seer-issue-meta"><strong>${escapeHtml(issue.shortId)}</strong><span>${escapeHtml(issue.level)} · ${escapeHtml(issue.priority)} priority</span></div>
              <p>${Number.isFinite(issue.count) ? `${formatInteger(issue.count)} events` : 'Event count unavailable'}${Number.isFinite(issue.userCount) ? ` · ${formatInteger(issue.userCount)} users` : ''}</p>
              <div class="seer-issue-actions">
                ${issue.permalink ? `<a href="${escapeHtml(issue.permalink)}" target="_blank" rel="noreferrer">Open in Sentry ↗</a>` : ''}
                <button class="seer-button seer-analyze" type="button" data-project="${escapeHtml(project.slug)}" data-issue-id="${escapeHtml(issue.id)}" data-issue="${escapeHtml(issue.shortId)}">Analyze with Seer</button>
              </div>
            </article>`).join('')}</div>`;
    return `
      <article class="seer-project" data-state="${project.issueState === 'observed' ? 'observed' : 'unavailable'}">
        <div class="seer-project-heading"><h3>${escapeHtml(project.name)}</h3><span>${escapeHtml(repositoriesLabel)}</span></div>
        ${issueContent}
      </article>`;
  }).join('');
}

function updateSeerAccessControls() {
  seerAccessForm.hidden = false;
  const isLocked = seerAccessRequired && !seerAccessKey;
  seerAccessLabel.hidden = !isLocked;
  seerAccessInput.hidden = !isLocked;
  seerLockButton.hidden = !seerAccessRequired || isLocked;
  seerLoadButton.textContent = isLocked
    ? 'Unlock and load issues'
    : 'Load unresolved issues';
}

function seerHeaders(extra = {}) {
  const headers = { Accept: 'application/json', ...extra };
  if (seerAccessRequired && seerAccessKey) headers.Authorization = `Bearer ${seerAccessKey}`;
  return headers;
}

function clearSeerAnalysis() {
  activeSeerIssue = null;
  for (const button of seerProjectsRoot.querySelectorAll('.seer-analyze')) {
    button.disabled = false;
    button.textContent = 'Analyze with Seer';
  }
  activeSeerButton = null;
  seerAnalysis.hidden = true;
  seerAnalysisOutput.textContent = '';
  seerAnalysisRefresh.hidden = true;
}

function lockPublicSeer(message = 'Public Seer is locked. Enter the dashboard access key to load issues.') {
  seerAccessKey = '';
  seerProjectsRoot.replaceChildren();
  clearSeerAnalysis();
  updateSeerAccessControls();
  seerStatus.textContent = message;
  seerAccessInput.focus();
}

async function checkSeerAvailability() {
  try {
    const response = await fetch('/api/health', {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (!response.ok) throw new Error('Seer capability check failed');
    const health = await response.json();
    seerAccessRequired = health.seerAccessRequired === true;
    seerAccessForm.hidden = false;

    if (health.seerIssueAnalysis !== true) {
      seerAccessLabel.hidden = true;
      seerAccessInput.hidden = true;
      seerLoadButton.disabled = true;
      seerLoadButton.textContent = 'Public Seer not configured';
      seerLockButton.hidden = true;
      seerStatus.textContent = seerAccessRequired
        ? 'Public Seer is not configured for this deployment. The aggregate metrics dashboard remains available.'
        : 'Seer issue analysis is unavailable here. The public dashboard exposes aggregate metrics only.';
      return;
    }

    seerLoadButton.disabled = false;
    updateSeerAccessControls();
    seerStatus.textContent = seerAccessRequired
      ? 'Public Seer credentials are present. Enter the dashboard access key to load allowlisted issue metadata; Sentry permissions are checked when used, and the key stays in this tab only.'
      : 'No issue data is loaded yet. Loading is explicit and queries issue metadata only.';
  } catch {
    seerAccessForm.hidden = false;
    seerLoadButton.disabled = true;
    seerLoadButton.textContent = 'Seer unavailable';
    seerStatus.textContent = 'Seer capability could not be verified. Issue data has not been requested.';
  }
}

async function loadSeerIssues() {
  if (seerAccessRequired && !seerAccessKey) {
    const enteredKey = seerAccessInput.value.trim();
    if (!enteredKey) {
      seerStatus.textContent = 'Enter the dashboard access key before requesting issue metadata.';
      seerAccessInput.focus();
      return;
    }
    seerAccessKey = enteredKey;
    seerAccessInput.value = '';
  }

  seerLoadButton.disabled = true;
  seerLoadButton.textContent = 'Loading issues…';
  seerStatus.textContent = 'Querying unresolved issue metadata for the four allowlisted projects…';
  seerProjectsRoot.replaceChildren();
  try {
    const response = await fetch('/api/seer/issues?refresh=1', {
      headers: seerHeaders(),
      cache: 'no-store',
      credentials: 'same-origin',
    });
    const result = await response.json();
    if (response.status === 401) {
      lockPublicSeer('The dashboard access key was not accepted. Enter a valid key to unlock Seer.');
      return;
    }
    if (!response.ok) throw new Error(result.error ?? 'Issue metadata is unavailable.');
    renderSeerOverview(result);
    const total = result.projects.reduce((sum, project) => sum + (project.issues?.length ?? 0), 0);
    const unavailableProjects = result.projects.filter((project) => project.issueState !== 'observed').length;
    if (total > 0) {
      const partialNote = unavailableProjects > 0
        ? ` Issue metadata is unavailable for ${formatInteger(unavailableProjects)} project${unavailableProjects === 1 ? '' : 's'}.`
        : '';
      seerStatus.textContent = `Loaded ${formatInteger(total)} unresolved issue${total === 1 ? '' : 's'} across available projects. Select an issue to request root-cause analysis.${partialNote}`;
    } else if (unavailableProjects > 0) {
      seerStatus.textContent = `Issue metadata is unavailable for ${formatInteger(unavailableProjects)} project${unavailableProjects === 1 ? '' : 's'}; no issue data was returned for the others. No Seer analysis was started.`;
    } else {
      seerStatus.textContent = 'No unresolved issue groups were returned for these projects. No Seer analysis was started.';
    }
  } catch (error) {
    seerStatus.textContent = error.message || 'Issue metadata is unavailable. Check Sentry access and project setup.';
    seerProjectsRoot.replaceChildren();
  } finally {
    seerLoadButton.disabled = false;
    updateSeerAccessControls();
  }
}

function renderSeerAnalysis(result) {
  const stateLabel = result.status === 'completed'
    ? 'completed'
    : result.status === 'failed'
      ? 'failed'
      : result.status === 'not_started'
        ? 'no run state'
        : 'in progress';
  seerAnalysis.hidden = false;
  seerAnalysisOutput.textContent = `${result.project} · ${result.issue} · ${stateLabel}\n\n${result.analysisText}`;
  seerAnalysisRefresh.hidden = result.status !== 'running';
  seerAnalysisRefresh.disabled = false;
  seerAnalysisRefresh.textContent = 'Check status';
}

function setSeerAnalysisBusy(busy) {
  for (const button of seerProjectsRoot.querySelectorAll('.seer-analyze')) {
    button.disabled = busy;
  }
  if (activeSeerButton) {
    activeSeerButton.textContent = busy ? 'Analysis in progress' : 'Analyze with Seer';
  }
}

async function readSeerResponse(response) {
  const result = await response.json();
  if (response.status === 401 && seerAccessRequired) {
    lockPublicSeer('The dashboard access key expired or was not accepted. Enter a valid key to unlock Seer.');
    throw new Error('Public Seer is locked.');
  }
  if (!response.ok) throw new Error(result.error ?? 'Seer request failed.');
  return result;
}

async function checkActiveSeerStatus() {
  if (!activeSeerIssue) return null;
  const { project, issue, issueId } = activeSeerIssue;
  const params = new URLSearchParams({ project, issue, issueId });
  const response = await fetch(`/api/seer/status?${params}`, {
    headers: seerHeaders(),
    cache: 'no-store',
    credentials: 'same-origin',
  });
  return readSeerResponse(response);
}

function waitForSeer(delay) {
  return new Promise((resolve) => window.setTimeout(resolve, delay));
}

async function pollActiveSeerStatus() {
  for (let attempt = 0; attempt < SEER_STATUS_POLL_ATTEMPTS; attempt += 1) {
    await waitForSeer(SEER_STATUS_POLL_MS);
    if (!activeSeerIssue || (seerAccessRequired && !seerAccessKey)) return;
    try {
      const result = await checkActiveSeerStatus();
      renderSeerAnalysis(result);
      if (result.status !== 'running') {
        setSeerAnalysisBusy(false);
        seerStatus.textContent = result.status === 'completed'
          ? 'Seer completed root-cause analysis. Review the bounded result; no code or pull request was generated.'
          : result.status === 'not_started'
            ? 'No Seer run state exists for this issue. A new analysis was not started by this status check.'
            : 'Seer could not complete root-cause analysis. No code or pull request was generated.';
        return;
      }
      seerAnalysisOutput.textContent = `${result.project} · ${result.issue} · in progress\n\n${result.analysisText}`;
    } catch (error) {
      seerAnalysisOutput.textContent = error.message || 'Seer status is temporarily unavailable.';
      seerAnalysisRefresh.hidden = false;
      return;
    }
  }
  seerAnalysisOutput.textContent += '\n\nAutomatic status checks stopped after two minutes. Use “Check status” to poll again.';
  seerAnalysisRefresh.hidden = false;
}

async function analyzeWithSeer(project, issue, issueId, button) {
  const approved = window.confirm(
    `Send Sentry issue ${issue} from ${project} to Sentry Seer for root-cause analysis? This requests analysis only; it will not generate code changes or open a pull request.`,
  );
  if (!approved) return;

  activeSeerIssue = { project, issue, issueId };
  activeSeerButton = button;
  setSeerAnalysisBusy(true);
  seerAnalysis.hidden = false;
  seerAnalysisRefresh.hidden = true;
  seerAnalysisOutput.textContent = 'Sentry Seer is starting root-cause-only analysis. This may take a few minutes.';
  seerAnalysis.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  try {
    const response = await fetch('/api/seer/analyze', {
      method: 'POST',
      headers: seerHeaders({ 'Content-Type': 'application/json' }),
      cache: 'no-store',
      credentials: 'same-origin',
      body: JSON.stringify({ project, issue, issueId }),
    });
    const result = await readSeerResponse(response);
    renderSeerAnalysis(result);
    if (result.status === 'running') void pollActiveSeerStatus();
    else {
      setSeerAnalysisBusy(false);
      seerStatus.textContent = 'A Seer run already exists for this issue. Its root-cause state is shown; no second run was started.';
    }
  } catch (error) {
    seerAnalysisOutput.textContent = error.message || 'Seer analysis failed. Check Sentry access and project configuration.';
    seerAnalysisRefresh.hidden = false;
  }
}

periodSelect.addEventListener('change', () => loadMetrics(true));
refreshButton.addEventListener('click', () => loadMetrics(true));
seerAccessForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!seerLoadButton.disabled) void loadSeerIssues();
});
seerLockButton.addEventListener('click', () => lockPublicSeer());
seerProjectsRoot.addEventListener('click', (event) => {
  const button = event.target.closest('.seer-analyze');
  if (!button || button.disabled) return;
  void analyzeWithSeer(button.dataset.project, button.dataset.issue, button.dataset.issueId, button);
});
seerAnalysisRefresh.addEventListener('click', async () => {
  if (!activeSeerIssue || seerAnalysisRefresh.disabled) return;
  seerAnalysisRefresh.disabled = true;
  seerAnalysisRefresh.textContent = 'Checking…';
  try {
    const result = await checkActiveSeerStatus();
    renderSeerAnalysis(result);
    if (result.status !== 'running') {
      setSeerAnalysisBusy(false);
      seerStatus.textContent = result.status === 'completed'
        ? 'Seer completed root-cause analysis. Review the bounded result; no code or pull request was generated.'
        : result.status === 'not_started'
          ? 'No Seer run state exists for this issue. A new analysis was not started by this status check.'
          : 'Seer could not complete root-cause analysis. No code or pull request was generated.';
    } else {
      seerStatus.textContent = 'Seer is still processing the root-cause analysis.';
    }
  } catch (error) {
    seerAnalysisOutput.textContent = error.message || 'Seer status is temporarily unavailable.';
    seerAnalysisRefresh.hidden = false;
  } finally {
    if (!seerAnalysisRefresh.hidden) seerAnalysisRefresh.disabled = false;
  }
});
seerAnalysisClose.addEventListener('click', () => {
  clearSeerAnalysis();
});
window.addEventListener('pagehide', () => {
  seerAccessKey = '';
});
for (const button of projectFilterButtons) {
  button.addEventListener('click', () => {
    activeProjectFilter = button.dataset.projectFilter;
    applyProjectFilter();
  });
}
void loadMetrics();
void checkSeerAvailability();
