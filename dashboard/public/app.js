const projectsRoot = document.querySelector('#projects');
const notice = document.querySelector('#notice');
const periodSelect = document.querySelector('#period');
const refreshButton = document.querySelector('#refresh');
const updatedAt = document.querySelector('#updated-at');
const sourceState = document.querySelector('#source-state');
const MIN_P95_SAMPLES = 100;

const METRICS = [
  { key: 'aiRequests', label: 'AI request attempts', format: (value) => formatInteger(value) },
  { key: 'p95DurationMs', label: 'p95 AI latency', format: (value) => `${formatNumber(value, 1)} ms` },
  { key: 'operations', label: 'Operations', format: (value) => formatInteger(value) },
  { key: 'p95OperationDurationMs', label: 'p95 operation duration', format: (value) => `${formatNumber(value, 1)} ms` },
  { key: 'reportedTokens', label: 'Reported tokens', format: (value) => formatInteger(value) },
  { key: 'retries', label: 'Retries', format: (value) => formatInteger(value) },
  { key: 'fallbacks', label: 'Fallbacks', format: (value) => formatInteger(value) },
];

function formatInteger(value) {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(value);
}

function formatNumber(value, maximumFractionDigits = 2) {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits }).format(value);
}

function emptyValue(project, metric) {
  if (metric.key === 'reportedTokens' && project.tokenAvailability === 'unavailable') {
    return 'Unavailable';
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
  if (project.metricStatus === 'unavailable') return 'Query unavailable';
  return project.status === 'unavailable' ? 'Unavailable' : 'No data';
}

function metricDescription(project, metric) {
  if (metric.key === 'reportedTokens' && project.tokenAvailability === 'unavailable') {
    return project.tokenCaveat ?? 'Provider token usage is unavailable on this path.';
  }
  if (project.metricStatus === 'unavailable') {
    return project.metricError ?? 'Metric query unavailable; no value was substituted.';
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
  if (metric.key === 'p95DurationMs' || metric.key === 'p95OperationDurationMs') {
    return `Sentry p95 is hidden below ${MIN_P95_SAMPLES} samples; the threshold is a reporting guard, not a statistical guarantee.`;
  }
  return project.error ?? 'Aggregate from the selected Sentry metrics window.';
}

function metricMarkup(project, metric) {
  const value = project.metrics?.[metric.key];
  const isObserved = typeof value === 'number' && Number.isFinite(value);
  const isAiP95 = metric.key === 'p95DurationMs';
  const isOperationP95 = metric.key === 'p95OperationDurationMs';
  const sampleCount = isAiP95
    ? project.metrics?.aiRequestSamples
    : isOperationP95
      ? project.metrics?.operationSamples
      : undefined;
  const isP95 = isAiP95 || isOperationP95;
  const isUnderpowered = isObserved && isP95 && (!Number.isInteger(sampleCount) || sampleCount < MIN_P95_SAMPLES);
  const display = isUnderpowered
    ? `Underpowered · n=${Number.isInteger(sampleCount) ? formatInteger(sampleCount) : 'unavailable'}`
    : isObserved
      ? `${metric.format(value)}${isP95 ? ` · n=${formatInteger(sampleCount)}` : ''}`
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
      <p class="metric-label">${escapeHtml(metric.label)}</p>
      <p class="${valueClass}">${escapeHtml(displayValue)}</p>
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
  const value = signal.unit === 'ms'
    ? `${formatNumber(signal.value, 1)} ms`
    : `${formatInteger(signal.value)} ${signal.unit}`;
  const sample = Number.isInteger(signal.sampleCount) ? ` · n=${formatInteger(signal.sampleCount)}` : '';
  return `${value}${sample}`;
}

function evidenceRowMarkup(row) {
  const count = Number.isFinite(row.count) ? formatInteger(row.count) : 'No count';
  const sampleCount = Number.isInteger(row.sampleCount) ? ` · n=${formatInteger(row.sampleCount)}` : '';
  const hasP95 = Number.isFinite(row.durationP95Ms);
  const hasEnoughSamples = Number.isInteger(row.sampleCount) && row.sampleCount >= MIN_P95_SAMPLES;
  const duration = hasP95 && hasEnoughSamples
    ? `${formatNumber(row.durationP95Ms, 1)} ms p95${sampleCount}`
    : hasP95
      ? `Underpowered p95${sampleCount || ' · n=unavailable'}`
      : 'p95 unavailable';
  const status = row.status && row.status !== 'unknown' ? ` · ${row.status}` : '';
  const usage = Number.isFinite(row.inputTokens) || Number.isFinite(row.outputTokens)
    ? `<span class="evidence-usage">Input ${Number.isFinite(row.inputTokens) ? formatInteger(row.inputTokens) : '—'} · output ${Number.isFinite(row.outputTokens) ? formatInteger(row.outputTokens) : '—'} tokens</span>`
    : '';
  return `
    <div class="evidence-row">
      <div><span class="evidence-category">${escapeHtml(row.category)}</span><strong>${escapeHtml(row.label)}</strong></div>
      <span class="evidence-detail">${escapeHtml(count)}${escapeHtml(status)}<br />${escapeHtml(duration)}</span>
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
  return `
    <section class="evidence-block" aria-label="${escapeHtml(project.name)} span evidence">
      <div class="evidence-heading"><span>Span evidence</span><span data-state="${escapeHtml(evidence.status)}">${escapeHtml(stateLabel)}</span></div>
      ${signals}
      ${spanRows}
      ${metricRows}
    </section>`;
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
  return `
    <article class="project-card" data-state="${escapeHtml(project.status)}">
      <div class="project-head">
        <div>
          <h2 class="project-name">${escapeHtml(project.name)}</h2>
          <p class="project-shape">${escapeHtml(project.shape)}</p>
        </div>
        <span class="status" data-state="${escapeHtml(project.status)}">${escapeHtml(statusLabel)}</span>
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

  const hasQueryErrors = data.projects.some((project) => project.metricStatus === 'unavailable' || project.spanEvidence?.status === 'unavailable');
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

async function loadMetrics(force = false) {
  refreshButton.disabled = true;
  const originalLabel = refreshButton.innerHTML;
  refreshButton.innerHTML = '<span aria-hidden="true">↻</span> Loading';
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
    projectsRoot.innerHTML = '<div class="loading-card">No values loaded. No synthetic numbers are displayed.</div>';
  } finally {
    refreshButton.disabled = false;
    refreshButton.innerHTML = originalLabel;
  }
}

periodSelect.addEventListener('change', () => loadMetrics(true));
refreshButton.addEventListener('click', () => loadMetrics(true));
void loadMetrics();
