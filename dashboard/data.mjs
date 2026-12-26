const COMMON_METRIC_KEYS = Object.freeze([
  'aiRequests',
  'aiRequestSamples',
  'p95DurationMs',
  'operations',
  'operationSamples',
  'p95OperationDurationMs',
  'reportedTokens',
  'retries',
  'fallbacks',
]);

const SAFE_SPAN_STATUSES = new Set([
  'ok', 'error', 'cancelled', 'unknown', 'internal_error', 'unknown_error',
  'invalid_argument', 'deadline_exceeded', 'not_found', 'already_exists',
  'permission_denied', 'resource_exhausted', 'failed_precondition', 'aborted',
  'out_of_range', 'unimplemented', 'unavailable', 'data_loss', 'unauthenticated',
]);
const SAFE_HUMANLAYER_DECISIONS = new Set(['approve', 'reject', 'escalate', 'abstain', 'veto', 'challenge']);
const SAFE_HUMANLAYER_MODELS = new Set(['gemma2:2b', 'synthetic-smoke']);
const SAFE_HUMANLAYER_TOOLS = new Set(['retrieve_security_policy']);
const SAFE_HAVEN_OPERATIONS = new Set([
  'assistant_proxy', 'grant_research', 'fire_briefing_workflow', 'fire_briefing',
  'fire_prediction', 'ffdi_calculation', 'xgboost_prediction', 'feed_publish',
]);
const SAFE_HAVEN_SPANS = new Set(['haven.prediction', 'haven.ffdi', 'haven.ml.inference']);
const SAFE_PACEMATE_SPANS = new Set(['pacemate.speech_analysis', 'text_completion phi3']);

export const PROJECTS = Object.freeze([
  {
    slug: 'humanlayer',
    query: 'app:humanlayer',
    name: 'HumanLayer',
    shape: 'Python multi-agent governance',
    tokenAvailability: 'reported-only',
    tokenCaveat: 'Provider-reported usage is read from model spans when present; no value is inferred from request size.',
    caveat: 'Agent, model, and tool spans are the clearest evidence for this workload; custom whole-agent metric series may be absent.',
    operations: 'instrumented',
    retries: 'instrumented',
    fallbacks: 'not-applicable',
    fallbackNote: 'No automatic fallback path exists; failed model calls are surfaced after the retry policy is exhausted.',
    spanKind: 'humanlayer',
    spanQuery: 'project:humanlayer gen_ai.operation.type:[agent,ai_client,tool]',
    spanFields: [
      'gen_ai.operation.type',
      'gen_ai.agent.name',
      'gen_ai.request.model',
      'gen_ai.tool.name',
      'humanlayer.agent.decision',
      'span.status',
      'count()',
      'p95(span.duration)',
      'sum(gen_ai.usage.input_tokens)',
      'sum(gen_ai.usage.output_tokens)',
    ],
  },
  {
    slug: 'docgrity-vscode',
    query: 'app:docgrity-vscode operation:scan',
    name: 'Docgrity for VS Code',
    shape: 'Editor extension with local scan and optional model calls',
    tokenAvailability: 'unavailable',
    tokenCaveat: 'Unavailable: the vscode.lm API does not expose provider token usage on this path.',
    caveat: 'Scan-span attributes expose aggregate findings, document, and candidate-pair counts; no document content is queried.',
    operations: 'instrumented',
    retries: 'not-applicable',
    retryNote: 'The current model path has no retry loop; request failures surface to the scan.',
    fallbacks: 'not-applicable',
    fallbackNote: 'No-agent mode is an explicit scan choice, not a model-failure fallback.',
    spanKind: 'docgrity',
    spanQuery: 'project:docgrity-vscode span.op:docgrity.scan',
    spanFields: [
      'count()',
      'p95(span.duration)',
      'sum(tags[docgrity.scan.finding_count,number])',
      'sum(tags[docgrity.scan.document_count,number])',
      'sum(tags[docgrity.scan.pair_count,number])',
    ],
  },
  {
    slug: 'project-haven',
    query: 'app:project-haven',
    metricDimensions: ['operation'],
    name: 'Project Haven',
    shape: 'Service gateway, prediction workflow, and ML sidecar',
    tokenAvailability: 'reported-only',
    tokenCaveat: 'Usage is shown only when a provider reports it; conventional FFDI/XGBoost stages do not produce GenAI token counts.',
    caveat: 'The prediction path contains deterministic FFDI and conventional XGBoost stages; neither is labeled GenAI.',
    operations: 'instrumented',
    retries: 'not-applicable',
    retryNote: 'The measured prediction path has no retry loop; fallback metrics cover the actual XGBoost-to-FFDI path.',
    fallbacks: 'instrumented',
    spanKind: 'haven',
    spanQuery: 'project:project-haven (span.op:haven.prediction OR span.op:haven.ffdi OR span.op:haven.ml.inference)',
    spanFields: [
      'span.op',
      'count()',
      'p95(span.duration)',
    ],
  },
  {
    slug: 'pacemate',
    query: 'app:pacemate operation:speech_analysis',
    name: 'PaceMate',
    shape: 'Phoenix speech-analysis workflow with local Ollama',
    tokenAvailability: 'reported-only',
    tokenCaveat: 'Ollama usage is shown only when the local provider reports token fields; no count is estimated.',
    caveat: 'Provider-attempt failures, application span success, and rule-based fallbacks are separate signals.',
    requestDurationCaveat: 'PaceMate provider-attempt duration includes failed connections; it is not model inference time.',
    operations: 'instrumented',
    retries: 'not-applicable',
    retryNote: 'The current Ollama request path has no retry loop; failures use the separately instrumented rule-based fallback.',
    fallbacks: 'instrumented',
    spanKind: 'pacemate',
    spanQuery: 'project:pacemate (span.op:pacemate.speech_analysis OR span.op:"text_completion phi3")',
    spanFields: [
      'span.op',
      'span.status',
      'count()',
      'p95(span.duration)',
    ],
  },
]);

export function readPeriod(value) {
  return ['1h', '24h', '7d', '30d'].includes(value) ? value : '24h';
}

function metricFieldsFor(project) {
  const appFilter = `\`app:${project.slug}\``;
  return {
    aiRequests: 'sum(value,aobs.ai.requests,counter,none)',
    aiRequestSamples: `count_if(${appFilter},value,aobs.ai.request.duration,distribution,millisecond)`,
    p95DurationMs: 'p95(value,aobs.ai.request.duration,distribution,millisecond)',
    operations: 'sum(value,aobs.operations,counter,none)',
    operationSamples: `count_if(${appFilter},value,aobs.operation.duration,distribution,millisecond)`,
    p95OperationDurationMs: 'p95(value,aobs.operation.duration,distribution,millisecond)',
    reportedTokens: 'sum(value,aobs.ai.tokens,counter,none)',
    retries: 'sum(value,aobs.ai.retries,counter,none)',
    fallbacks: 'sum(value,aobs.fallbacks,counter,none)',
  };
}

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function numericValues(rows, field) {
  return rows.map((row) => finiteNumber(row?.[field])).filter((value) => value !== null);
}

function sumRows(rows, field) {
  const values = numericValues(rows, field);
  return values.length > 0 ? values.reduce((total, value) => total + value, 0) : null;
}

function singleAggregate(rows, field) {
  return rows.length === 1 ? finiteNumber(rows[0]?.[field]) : null;
}

function emptyMetrics() {
  return Object.fromEntries(COMMON_METRIC_KEYS.map((key) => [key, null]));
}

function aggregateMetrics(rows, fields) {
  return {
    aiRequests: sumRows(rows, fields.aiRequests),
    aiRequestSamples: sumRows(rows, fields.aiRequestSamples),
    p95DurationMs: singleAggregate(rows, fields.p95DurationMs),
    operations: sumRows(rows, fields.operations),
    operationSamples: sumRows(rows, fields.operationSamples),
    p95OperationDurationMs: singleAggregate(rows, fields.p95OperationDurationMs),
    reportedTokens: sumRows(rows, fields.reportedTokens),
    retries: sumRows(rows, fields.retries),
    fallbacks: sumRows(rows, fields.fallbacks),
  };
}

function hasMetricValue(metrics) {
  return [
    'aiRequests',
    'p95DurationMs',
    'operations',
    'p95OperationDurationMs',
    'reportedTokens',
    'retries',
    'fallbacks',
  ].some((key) => finiteNumber(metrics[key]) !== null);
}

function safeLabel(value, allowlist, fallback = 'Other') {
  return typeof value === 'string' && allowlist.has(value) ? value : fallback;
}

function signal(label, value, unit, sampleCount = null, isP95 = false) {
  const numeric = finiteNumber(value);
  if (numeric === null) return null;
  return {
    label,
    value: numeric,
    unit,
    sampleCount: finiteNumber(sampleCount),
    isP95,
  };
}

function spanCount(rows) {
  return sumRows(rows, 'count()');
}

function durationP95(row) {
  return finiteNumber(row?.['p95(span.duration)']);
}

function evidenceRow(category, label, row, extra = {}, labelAllowlist, fallback = 'Other') {
  return {
    category,
    label: safeLabel(label, labelAllowlist, fallback),
    count: finiteNumber(row?.['count()']),
    durationP95Ms: durationP95(row),
    sampleCount: finiteNumber(row?.['count()']),
    status: safeLabel(row?.['span.status'], SAFE_SPAN_STATUSES, 'unknown'),
    ...extra,
  };
}

function buildHumanLayerEvidence(rows) {
  const agentRows = rows.filter((row) => row['gen_ai.operation.type'] === 'agent');
  const modelRows = rows.filter((row) => row['gen_ai.operation.type'] === 'ai_client');
  const toolRows = rows.filter((row) => row['gen_ai.operation.type'] === 'tool');
  const signals = [
    signal('Agent invocations', spanCount(agentRows), 'spans'),
    signal('Provider model-call spans', spanCount(modelRows), 'spans'),
    signal('Tool invocations', spanCount(toolRows), 'spans'),
    signal('Provider-reported input tokens', sumRows(modelRows, 'sum(gen_ai.usage.input_tokens)'), 'tokens'),
    signal('Provider-reported output tokens', sumRows(modelRows, 'sum(gen_ai.usage.output_tokens)'), 'tokens'),
  ].filter(Boolean);
  const breakdown = rows.map((row) => {
    const kind = row['gen_ai.operation.type'];
    const isAgent = kind === 'agent';
    const isModel = kind === 'ai_client';
    const labelAllowlist = isAgent
      ? SAFE_HUMANLAYER_DECISIONS
      : isModel
        ? SAFE_HUMANLAYER_MODELS
        : SAFE_HUMANLAYER_TOOLS;
    const fallback = isAgent ? 'Agent' : isModel ? 'Provider model' : 'Tool';
    const label = isAgent
      ? row['humanlayer.agent.decision']
      : isModel
        ? row['gen_ai.request.model']
        : row['gen_ai.tool.name'];
    return evidenceRow(
      isAgent ? 'Agent decision' : isModel ? 'Provider model' : 'Tool',
      label,
      row,
      {
        inputTokens: finiteNumber(row['sum(gen_ai.usage.input_tokens)']),
        outputTokens: finiteNumber(row['sum(gen_ai.usage.output_tokens)']),
      },
      labelAllowlist,
      fallback,
    );
  });
  return { signals, breakdown };
}

function buildDocgrityEvidence(rows) {
  const count = spanCount(rows);
  const sample = rows.length === 1 ? rows[0] : null;
  const signals = [
    signal('Scan spans', count, 'spans'),
    signal('Findings surfaced', sumRows(rows, 'sum(tags[docgrity.scan.finding_count,number])'), 'findings'),
    signal('Documents scanned', sumRows(rows, 'sum(tags[docgrity.scan.document_count,number])'), 'documents'),
    signal('Candidate pairs evaluated', sumRows(rows, 'sum(tags[docgrity.scan.pair_count,number])'), 'pairs'),
    signal('Scan p95 duration', durationP95(sample), 'ms', count, true),
  ].filter(Boolean);
  return { signals, breakdown: [] };
}

function buildHavenEvidence(rows) {
  const labels = new Map([
    ['haven.prediction', 'Prediction requests'],
    ['haven.ffdi', 'FFDI calculations'],
    ['haven.ml.inference', 'XGBoost inferences'],
  ]);
  const signals = rows.map((row) => {
    const operation = row['span.op'];
    const label = labels.get(operation);
    return label ? signal(label, finiteNumber(row['count()']), 'spans') : null;
  }).filter(Boolean);
  const stageRows = rows.map((row) => evidenceRow(
    'Span stage',
    row['span.op'],
    row,
    {},
    SAFE_HAVEN_SPANS,
    'Other stage',
  ));
  return {
    signals,
    breakdown: stageRows,
  };
}

function buildHavenOperationMetrics(rows) {
  return rows.map((row) => ({
    category: 'Operation metric',
    label: safeLabel(row.operation, SAFE_HAVEN_OPERATIONS),
    count: finiteNumber(row['sum(value,aobs.operations,counter,none)']),
    durationP95Ms: finiteNumber(row['p95(value,aobs.operation.duration,distribution,millisecond)']),
    sampleCount: finiteNumber(row['count_if(`app:project-haven`,value,aobs.operation.duration,distribution,millisecond)']),
    status: null,
  }));
}

function buildPaceMateEvidence(rows) {
  const applicationRows = rows.filter((row) => row['span.op'] === 'pacemate.speech_analysis');
  const providerRows = rows.filter((row) => row['span.op'] === 'text_completion phi3');
  const failedProviderRows = providerRows.filter((row) => row['span.status'] === 'internal_error');
  const signals = [
    signal('Speech-analysis spans', spanCount(applicationRows), 'spans'),
    signal('Provider-attempt spans', spanCount(providerRows), 'spans'),
    signal('Failed provider spans', spanCount(failedProviderRows), 'spans'),
  ].filter(Boolean);
  const breakdown = rows.map((row) => evidenceRow(
    'Application/provider span',
    row['span.op'],
    row,
    {},
    SAFE_PACEMATE_SPANS,
    'Other operation',
  ));
  return { signals, breakdown };
}

function buildEvidence(project, rows, queryFailed) {
  let evidence = { signals: [], breakdown: [] };
  if (project.spanKind === 'humanlayer') evidence = buildHumanLayerEvidence(rows);
  if (project.spanKind === 'docgrity') evidence = buildDocgrityEvidence(rows);
  if (project.spanKind === 'haven') evidence = buildHavenEvidence(rows);
  if (project.spanKind === 'pacemate') evidence = buildPaceMateEvidence(rows);
  return {
    status: queryFailed ? 'unavailable' : rows.length > 0 ? 'observed' : 'no-data',
    source: 'Sentry spans dataset',
    signals: evidence.signals,
    breakdown: evidence.breakdown,
  };
}

function noDataProject(project, error) {
  return {
    slug: project.slug,
    name: project.name,
    shape: project.shape,
    tokenAvailability: project.tokenAvailability,
    tokenCaveat: project.tokenCaveat,
    requestDurationCaveat: project.requestDurationCaveat,
    p95OperationGrouped: Boolean(project.metricDimensions),
    caveat: project.caveat,
    operations: project.operations,
    retries: project.retries,
    retryNote: project.retryNote,
    fallbacks: project.fallbacks,
    fallbackNote: project.fallbackNote,
    status: 'unavailable',
    metricStatus: 'unavailable',
    spanEvidence: { status: 'unavailable', source: 'Sentry spans dataset', signals: [], breakdown: [] },
    operationBreakdown: [],
    metrics: emptyMetrics(),
    source: 'Sentry Explore metrics and spans datasets',
    error,
  };
}

export async function queryProject(project, period, queryFn) {
  const metricFields = metricFieldsFor(project);
  const plans = [
    {
      key: 'metrics',
      project: project.slug,
      dataset: 'tracemetrics',
      fields: [...(project.metricDimensions ?? []), ...Object.values(metricFields)],
      query: project.query,
    },
    {
      key: 'spans',
      project: project.slug,
      dataset: 'spans',
      fields: project.spanFields,
      query: project.spanQuery,
    },
  ];
  const settled = await Promise.all(plans.map(async (plan) => {
    try {
      const rows = await queryFn({
        project: plan.project,
        dataset: plan.dataset,
        fields: plan.fields,
        query: plan.query,
        period,
      });
      return { key: plan.key, rows };
    } catch {
      return { key: plan.key, error: true, rows: [] };
    }
  }));
  const result = Object.fromEntries(settled.map(({ key, ...value }) => [key, value]));
  const metricRows = result.metrics?.rows ?? [];
  const spanRows = result.spans?.rows ?? [];
  const metrics = result.metrics?.error ? emptyMetrics() : aggregateMetrics(metricRows, metricFields);
  const metricHasData = hasMetricValue(metrics);
  const operationBreakdown = project.spanKind === 'haven' && !result.metrics?.error
    ? buildHavenOperationMetrics(metricRows)
    : [];
  const spanEvidence = buildEvidence(project, spanRows, result.spans?.error === true);
  const spanHasData = spanEvidence.status === 'observed';
  const metricFailed = result.metrics?.error === true;
  const spanFailed = result.spans?.error === true;
  const anyQueryFailed = metricFailed || spanFailed;
  const hasData = metricHasData || spanHasData || operationBreakdown.length > 0;
  const status = anyQueryFailed
    ? hasData ? 'partial' : 'unavailable'
    : hasData ? 'live' : 'no-data';

  return {
    slug: project.slug,
    name: project.name,
    shape: project.shape,
    tokenAvailability: project.tokenAvailability,
    tokenCaveat: project.tokenCaveat,
    requestDurationCaveat: project.requestDurationCaveat,
    p95OperationGrouped: Boolean(project.metricDimensions),
    caveat: project.caveat,
    operations: project.operations,
    retries: project.retries,
    retryNote: project.retryNote,
    fallbacks: project.fallbacks,
    fallbackNote: project.fallbackNote,
    status,
    metricStatus: metricFailed ? 'unavailable' : metricHasData ? 'observed' : 'no-data',
    spanEvidence,
    operationBreakdown,
    metrics,
    source: 'Sentry Explore metrics and spans datasets',
    error: !hasData && anyQueryFailed
      ? 'Sentry Explore query failed. Check project access and try again.'
      : null,
    metricError: metricFailed ? 'Metric query unavailable; no value was substituted.' : null,
    spanError: spanFailed ? 'Span query unavailable; no value was substituted.' : null,
    breakdownError: null,
  };
}

export async function collectSentryData(period, queryFn) {
  const projects = await Promise.all(PROJECTS.map((project) => queryProject(project, period, queryFn)));
  return {
    period,
    source: 'Sentry Explore metrics and spans datasets; aggregate data only',
    fetchedAt: new Date().toISOString(),
    projects,
  };
}

export function unavailableProject(project, error) {
  return noDataProject(project, error);
}
