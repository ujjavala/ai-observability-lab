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
const SAFE_HUMANLAYER_MODELS = new Set(['gemma2:2b', 'llama3.1:8b', 'synthetic-smoke']);
const SAFE_HUMANLAYER_TOOLS = new Set(['retrieve_security_policy']);
const SAFE_DOCGRITY_ASSESSMENTS = new Set(['pair', 'duplicate', 'contradiction', 'open_question', 'issue_draft']);
const SAFE_DOCGRITY_FAILURE_STAGES = new Set(['model_selection', 'send_request', 'stream_response', 'response_validation']);
const SAFE_HAVEN_OPERATIONS = new Set([
  'assistant_proxy', 'grant_research', 'fire_briefing_workflow', 'fire_briefing',
  'fire_prediction', 'ffdi_calculation', 'xgboost_prediction', 'feed_publish',
]);
const SAFE_HAVEN_FAILURE_STAGES = new Set([
  'upstream_http', 'upstream_request', 'response_parse', 'model_unavailable',
  'feed_publish', 'persistence', 'event_publish', 'cancelled',
]);
const SAFE_HAVEN_PROVIDERS = new Set(['ollama']);
const SAFE_HAVEN_MODELS = new Set(['nous-hermes2', 'llama3.1:8b']);
const SAFE_PACEMATE_SPANS = new Set(['pacemate.speech_analysis', 'text_completion phi3']);
const SAFE_PACEMATE_ERRORS = new Set([
  'timeout', 'request_error', 'http_4xx', 'http_5xx', 'invalid_response', 'unexpected_http_status',
]);
const SAFE_PACEMATE_PROVIDERS = new Set(['ollama']);
const SAFE_PACEMATE_MODELS = new Set(['phi3']);
const SAFE_HAVEN_OPERATION_LABELS = new Map([
  ['assistant_proxy', 'Assistant proxy'],
  ['grant_research', 'Grant research'],
  ['fire_briefing_workflow', 'Fire briefing workflow'],
  ['fire_briefing', 'Fire briefing model call'],
  ['fire_prediction', 'Prediction requests'],
  ['ffdi_calculation', 'FFDI calculations'],
  ['xgboost_prediction', 'XGBoost inferences'],
  ['feed_publish', 'Feed publish'],
]);
const SAFE_HAVEN_GEN_AI_OPERATIONS = new Set(['assistant_proxy', 'grant_research', 'fire_briefing']);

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
      'failure_rate()',
      'failure_count()',
      'count()',
      'p50(span.duration)',
      'p95(span.duration)',
      'gen_ai.system',
      'sum(gen_ai.usage.input_tokens)',
      'sum(gen_ai.usage.output_tokens)',
    ],
    spanSummaryQuery: 'project:humanlayer gen_ai.operation.type:[agent,ai_client,tool]',
    spanSummaryFields: [
      'gen_ai.operation.type',
      'count()',
      'p50(span.duration)',
      'p95(span.duration)',
      'sum(gen_ai.usage.input_tokens)',
      'sum(gen_ai.usage.output_tokens)',
    ],
    retrySpanQuery: 'project:humanlayer gen_ai.operation.type:ai_client',
    retrySpanFields: ['tags[humanlayer.retry.attempt,number]', 'count()'],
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
    spanQuery: 'project:docgrity-vscode (span.op:docgrity.scan OR span.op:gen_ai.chat)',
    spanFields: [
      'span.op',
      'span.status',
      'failure_rate()',
      'failure_count()',
      'count()',
      'p50(span.duration)',
      'p95(span.duration)',
      'tags[docgrity.scan.engine,string]',
      'tags[docgrity.scan.status,string]',
      'tags[docgrity.failure.stage,string]',
      'tags[docgrity.assessment.type,string]',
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
    spanQuery: 'project:project-haven (span.op:haven.prediction OR span.op:haven.ffdi OR span.op:haven.ml.inference OR span.op:gen_ai.chat OR span.op:haven.workflow OR span.op:haven.feed.publish)',
    fallbackSpanQuery: 'project:project-haven span.op:haven.prediction tags[haven.prediction.fallback,boolean]:true',
    fallbackSpanFields: ['count()'],
    spanFields: [
      'span.op',
      'span.status',
      'failure_rate()',
      'failure_count()',
      'count()',
      'p50(span.duration)',
      'p95(span.duration)',
      'tags[haven.operation,string]',
      'tags[haven.operation.status,string]',
      'tags[haven.failure.stage,string]',
      'tags[haven.prediction.fallback,boolean]',
      'http.response.status_code',
      'gen_ai.operation.name',
      'gen_ai.provider.name',
      'gen_ai.request.model',
      'sum(gen_ai.usage.input_tokens)',
      'sum(gen_ai.usage.output_tokens)',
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
    retries: 'instrumented',
    retryNote: 'A provider HTTP 5xx response gets one bounded retry; other failures or a failed retry use the rule-based fallback.',
    fallbacks: 'instrumented',
    spanKind: 'pacemate',
    spanQuery: 'project:pacemate (span.op:pacemate.speech_analysis OR span.op:"text_completion phi3")',
    retrySpanQuery: 'project:pacemate span.op:"text_completion phi3"',
    retrySpanFields: ['tags[pacemate.provider.attempt,number]', 'count()'],
    spanFields: [
      'span.op',
      'span.status',
      'error.type',
      'http.response.status_code',
      'failure_rate()',
      'failure_count()',
      'count()',
      'p50(span.duration)',
      'p95(span.duration)',
      'tags[pacemate.provider.attempt,number]',
      'gen_ai.system',
      'gen_ai.request.model',
      'tags[pacemate.feedback.source,string]',
      'tags[pacemate.ai.fallback,boolean]',
      'tags[pacemate.provider.timeout_ms,number]',
      'sum(gen_ai.usage.input_tokens)',
      'sum(gen_ai.usage.output_tokens)',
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

function durationP50(row) {
  return finiteNumber(row?.['p50(span.duration)']);
}

function safeHttpStatus(value) {
  return Number.isInteger(value) && value >= 100 && value <= 599 ? value : null;
}

function failureRatePercent(row) {
  const rate = finiteNumber(row?.['failure_rate()']);
  return rate !== null && rate >= 0 && rate <= 1 ? rate * 100 : null;
}

function failureSignal(label, rows) {
  const countRows = rows.map((row) => ({
    count: finiteNumber(row?.['count()']),
    failures: finiteNumber(row?.['failure_count()']),
    rate: finiteNumber(row?.['failure_rate()']),
  })).filter((row) => row.count !== null && row.count > 0 && row.failures !== null && row.failures >= 0);
  const count = countRows.reduce((total, row) => total + row.count, 0);
  const failures = countRows.reduce((total, row) => total + row.failures, 0);
  if (count <= 0) return null;
  const rateRows = countRows.filter((row) => row.rate !== null && row.rate >= 0 && row.rate <= 1);
  const rateSampleCount = rateRows.reduce((total, row) => total + row.count, 0);
  const weightedRates = rateRows.reduce((total, row) => {
    return total + row.rate * row.count;
  }, 0);
  const nativeRateIsComplete = rateSampleCount === count;
  return {
    label,
    value: Math.min(100, Math.max(0, (nativeRateIsComplete ? weightedRates / rateSampleCount : failures / count) * 100)),
    unit: '%',
    sampleCount: count,
    failureCount: failures,
  };
}

function evidenceRow(category, label, row, extra = {}, labelAllowlist, fallback = 'Other') {
  const count = finiteNumber(row?.['count()']);
  return {
    category,
    label: safeLabel(label, labelAllowlist, fallback),
    count,
    durationP50Ms: durationP50(row),
    durationP95Ms: durationP95(row),
    sampleCount: count,
    status: safeLabel(row?.['span.status'], SAFE_SPAN_STATUSES, 'unknown'),
    failureCount: finiteNumber(row?.['failure_count()']),
    failureRate: failureRatePercent(row),
    ...extra,
  };
}

function buildHumanLayerEvidence(rows) {
  const agentRows = rows.filter((row) => row['gen_ai.operation.type'] === 'agent');
  const modelRows = rows.filter((row) => row['gen_ai.operation.type'] === 'ai_client');
  const toolRows = rows.filter((row) => row['gen_ai.operation.type'] === 'tool');
  const signals = [
    signal('Agent invocations', spanCount(agentRows), 'spans'),
    failureSignal('Agent failure rate', agentRows),
    signal('Provider model-call spans', spanCount(modelRows), 'spans'),
    failureSignal('Model-call failure rate', modelRows),
    signal('Tool invocations', spanCount(toolRows), 'spans'),
    failureSignal('Tool failure rate', toolRows),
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
  const scanRows = rows.filter((row) => row['span.op'] === 'docgrity.scan');
  const modelRows = rows.filter((row) => row['span.op'] === 'gen_ai.chat');
  const singleScanRow = scanRows.length === 1 ? scanRows[0] : null;
  const signals = [
    signal('Scan spans', spanCount(scanRows), 'spans'),
    failureSignal('Scan failure rate', scanRows),
    signal('Findings surfaced', sumRows(scanRows, 'sum(tags[docgrity.scan.finding_count,number])'), 'findings'),
    signal('Documents scanned', sumRows(scanRows, 'sum(tags[docgrity.scan.document_count,number])'), 'documents'),
    signal('Candidate pairs evaluated', sumRows(scanRows, 'sum(tags[docgrity.scan.pair_count,number])'), 'pairs'),
    signal('Scan p95 duration', durationP95(singleScanRow), 'ms', finiteNumber(singleScanRow?.['count()']), true),
    signal('Provider model-call spans', spanCount(modelRows), 'spans'),
    failureSignal('Model-call failure rate', modelRows),
  ].filter(Boolean);
  const scanBreakdown = scanRows.map((row) => evidenceRow(
    'Scan engine',
    row['tags[docgrity.scan.engine,string]'],
    row,
    {
      scanStatus: safeLabel(row['tags[docgrity.scan.status,string]'], new Set(['started', 'success', 'partial_failure', 'error']), 'unknown'),
    },
    new Set(['ai', 'no-agent']),
    'Other engine',
  ));
  const modelBreakdown = modelRows.map((row) => {
    const assessment = row['tags[docgrity.assessment.type,string]'];
    const label = SAFE_DOCGRITY_ASSESSMENTS.has(assessment)
      ? assessment
      : 'Model request';
    return evidenceRow(
      'Model assessment',
      label,
      row,
      {
        failureStage: safeLabel(row['tags[docgrity.failure.stage,string]'], SAFE_DOCGRITY_FAILURE_STAGES, ''),
      },
      SAFE_DOCGRITY_ASSESSMENTS,
      'Model request',
    );
  });
  const allNoAgent = scanRows.length > 0 && scanRows.every((row) => row['tags[docgrity.scan.engine,string]'] === 'no-agent');
  const notes = modelRows.length > 0
    ? []
    : [allNoAgent
      ? 'No model spans were returned; the observed scans used explicit no-agent mode.'
      : 'No model spans were returned for this project and window.'];
  return { signals, breakdown: [...scanBreakdown, ...modelBreakdown], notes };
}

function buildHavenEvidence(rows) {
  const rowsForOperation = (operation) => rows.filter((row) => row['tags[haven.operation,string]'] === operation);
  const signals = [
    ...[
      ['fire_prediction', 'Prediction requests'],
      ['ffdi_calculation', 'FFDI calculations'],
      ['xgboost_prediction', 'XGBoost inferences'],
    ].map(([operation, label]) => signal(label, spanCount(rowsForOperation(operation)), 'spans')),
    ...[
      ['fire_prediction', 'Prediction failure rate'],
      ['ffdi_calculation', 'FFDI failure rate'],
      ['xgboost_prediction', 'XGBoost failure rate'],
    ].map(([operation, label]) => failureSignal(label, rowsForOperation(operation))),
    signal('GenAI requests', spanCount(rows.filter((row) => SAFE_HAVEN_GEN_AI_OPERATIONS.has(row['tags[haven.operation,string]']))), 'spans'),
    failureSignal('GenAI failure rate', rows.filter((row) => SAFE_HAVEN_GEN_AI_OPERATIONS.has(row['tags[haven.operation,string]']))),
    signal('Provider-reported input tokens', sumRows(rows, 'sum(gen_ai.usage.input_tokens)'), 'tokens'),
    signal('Provider-reported output tokens', sumRows(rows, 'sum(gen_ai.usage.output_tokens)'), 'tokens'),
  ].filter(Boolean);
  const stageRows = rows.map((row) => {
    const operation = row['tags[haven.operation,string]'];
    const genAi = SAFE_HAVEN_GEN_AI_OPERATIONS.has(operation);
    const operationLabel = SAFE_HAVEN_OPERATION_LABELS.get(operation) ?? 'Other stage';
    return evidenceRow(
      genAi ? 'GenAI request' : 'Workflow stage',
      operationLabel,
      row,
      {
        failureStage: safeLabel(row['tags[haven.failure.stage,string]'], SAFE_HAVEN_FAILURE_STAGES, ''),
        httpStatus: safeHttpStatus(row['http.response.status_code']),
        fallbackSelected: row['tags[haven.prediction.fallback,boolean]'] === true,
        provider: safeLabel(row['gen_ai.provider.name'], SAFE_HAVEN_PROVIDERS, ''),
        model: safeLabel(row['gen_ai.request.model'], SAFE_HAVEN_MODELS, ''),
        inputTokens: finiteNumber(row['sum(gen_ai.usage.input_tokens)']),
        outputTokens: finiteNumber(row['sum(gen_ai.usage.output_tokens)']),
      },
      new Set(SAFE_HAVEN_OPERATION_LABELS.values()),
      'Other stage',
    );
  });
  const notes = rows.some((row) => SAFE_HAVEN_GEN_AI_OPERATIONS.has(row['tags[haven.operation,string]']))
    ? []
    : ['No GenAI span rows were returned for this window; the prediction stages are deterministic FFDI and conventional XGBoost.'];
  return {
    signals,
    breakdown: stageRows,
    notes,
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
  const fallbackRows = applicationRows.filter((row) => row['tags[pacemate.ai.fallback,boolean]'] === true);
  const signals = [
    signal('Speech-analysis spans', spanCount(applicationRows), 'spans'),
    signal('Provider-attempt spans', spanCount(providerRows), 'spans'),
    failureSignal('Application failure rate', applicationRows),
    failureSignal('Provider failure rate', providerRows),
    signal('Rule-based fallback spans', spanCount(fallbackRows), 'spans'),
    failureSignal('Fallback workflow failure rate', fallbackRows),
    signal('Provider-reported input tokens', sumRows(providerRows, 'sum(gen_ai.usage.input_tokens)'), 'tokens'),
    signal('Provider-reported output tokens', sumRows(providerRows, 'sum(gen_ai.usage.output_tokens)'), 'tokens'),
  ].filter(Boolean);
  const applicationBreakdown = applicationRows.map((row) => evidenceRow(
    'Application workflow',
    'pacemate.speech_analysis',
    row,
    {},
    SAFE_PACEMATE_SPANS,
    'Other operation',
  ));
  const providerBreakdown = providerRows.map((row) => {
    const errorType = safeLabel(row['error.type'], SAFE_PACEMATE_ERRORS, 'Other provider error');
    return evidenceRow(
      'Provider attempt',
      errorType,
      row,
      {
        errorType,
        httpStatus: safeHttpStatus(row['http.response.status_code']),
        provider: safeLabel(row['gen_ai.system'], SAFE_PACEMATE_PROVIDERS, ''),
        model: safeLabel(row['gen_ai.request.model'], SAFE_PACEMATE_MODELS, ''),
        timeoutMs: finiteNumber(row['tags[pacemate.provider.timeout_ms,number]']),
        inputTokens: finiteNumber(row['sum(gen_ai.usage.input_tokens)']),
        outputTokens: finiteNumber(row['sum(gen_ai.usage.output_tokens)']),
      },
      SAFE_PACEMATE_ERRORS,
      'Other provider error',
    );
  });
  return { signals, breakdown: [...applicationBreakdown, ...providerBreakdown] };
}

function buildEvidence(project, rows, queryFailed) {
  let evidence = { signals: [], breakdown: [] };
  if (project.spanKind === 'humanlayer') evidence = buildHumanLayerEvidence(rows);
  if (project.spanKind === 'docgrity') evidence = buildDocgrityEvidence(rows);
  if (project.spanKind === 'haven') evidence = buildHavenEvidence(rows);
  if (project.spanKind === 'pacemate') evidence = buildPaceMateEvidence(rows);
  const modelRows = rows.filter((row) => {
    if (project.spanKind === 'humanlayer') return row['gen_ai.operation.type'] === 'ai_client';
    if (project.spanKind === 'docgrity') return row['span.op'] === 'gen_ai.chat';
    if (project.spanKind === 'haven') return SAFE_HAVEN_GEN_AI_OPERATIONS.has(row['tags[haven.operation,string]']);
    if (project.spanKind === 'pacemate') return row['span.op'] === 'text_completion phi3';
    return false;
  });
  return {
    status: queryFailed ? 'unavailable' : rows.length > 0 ? 'observed' : 'no-data',
    source: 'Sentry spans dataset',
    signals: evidence.signals,
    breakdown: evidence.breakdown,
    modelActivity: queryFailed
      ? { status: 'unavailable', note: 'Model-span activity could not be queried.' }
      : modelRows.length > 0
        ? { status: 'observed', note: 'GenAI model spans were returned for this window.' }
        : { status: 'no-data', note: 'No GenAI model spans were returned for this window.' },
    notes: evidence.notes ?? [],
  };
}

function buildSpanMetricEvidence(project, summaryRows, retryRows, fallbackRows, queryErrors) {
  const evidence = {};

  if (project.spanKind === 'humanlayer' && !queryErrors.spanSummary) {
    const agentRows = summaryRows.filter((row) => row['gen_ai.operation.type'] === 'agent');
    const modelRows = summaryRows.filter((row) => row['gen_ai.operation.type'] === 'ai_client');
    const agentCount = spanCount(agentRows);
    const modelCount = spanCount(modelRows);

    if (agentRows.length === 1 && agentCount !== null) {
      evidence.operations = {
        value: agentCount,
        label: 'Agent spans',
        source: 'Sentry spans',
        detail: 'Agent invocation count from Sentry spans.',
        description: 'Sentry agent-span count; separate from the missing custom operations metric series.',
      };
      const operationP95 = singleAggregate(agentRows, 'p95(span.duration)');
      if (operationP95 !== null) {
        evidence.p95OperationDurationMs = {
          value: operationP95,
          sampleCount: agentCount,
          label: 'Agent span p95',
          source: 'Sentry spans',
          detail: `${agentCount} agent spans in the percentile query.`,
          description: 'Sentry p95 for agent spans; separate from the missing custom operation-duration metric.',
        };
      }
    }

    if (modelRows.length === 1 && modelCount !== null) {
      evidence.aiRequests = {
        value: modelCount,
        label: 'Model-call spans',
        source: 'Sentry spans',
        preferred: true,
        detail: 'Model-call count from Sentry spans.',
        description: 'Sentry model-call span count; separate from custom AI-request metric observations.',
      };
      const modelP95 = singleAggregate(modelRows, 'p95(span.duration)');
      if (modelP95 !== null) {
        evidence.p95DurationMs = {
          value: modelP95,
          sampleCount: modelCount,
          label: 'Model span p95',
          source: 'Sentry spans',
          detail: `${modelCount} model-call spans in the percentile query.`,
          description: 'Sentry p95 for model-call spans; separate from the custom AI-request-duration metric.',
        };
      }
      const inputTokens = sumRows(modelRows, 'sum(gen_ai.usage.input_tokens)');
      const outputTokens = sumRows(modelRows, 'sum(gen_ai.usage.output_tokens)');
      if (inputTokens !== null && outputTokens !== null) {
        evidence.reportedTokens = {
          value: inputTokens + outputTokens,
          label: 'Reported tokens (span usage)',
          source: 'Sentry spans',
          inputTokens,
          outputTokens,
          detail: `${inputTokens} input · ${outputTokens} output tokens reported on model spans.`,
          description: `Provider-reported model-span usage: ${inputTokens} input and ${outputTokens} output tokens; separate from the custom token metric.`,
        };
      }
    }
  }

  if (project.spanKind === 'humanlayer' && !queryErrors.spanRetries && retryRows.length > 0) {
    const attemptRows = retryRows.filter((row) => {
      const attempt = finiteNumber(row['tags[humanlayer.retry.attempt,number]']);
      const count = finiteNumber(row['count()']);
      return Number.isInteger(attempt) && attempt >= 1 && count !== null && count >= 0;
    });
    if (attemptRows.length === retryRows.length) {
      const attemptsObserved = sumRows(attemptRows, 'count()');
      const retriesObserved = attemptRows
        .filter((row) => row['tags[humanlayer.retry.attempt,number]'] > 1)
        .reduce((total, row) => total + row['count()'], 0);
      if (attemptsObserved !== null) {
        evidence.retries = {
          value: retriesObserved,
          sampleCount: attemptsObserved,
          label: 'Retries (span attempts)',
          source: 'Sentry spans',
          detail: `${retriesObserved} retry attempts across ${attemptsObserved} model-call spans.`,
          description: `${retriesObserved} retry attempts across ${attemptsObserved} model-call spans, derived from the explicit attempt attribute.`,
        };
      }
    }
  }

  if (project.spanKind === 'pacemate' && !queryErrors.spanRetries && retryRows.length > 0) {
    const attemptRows = retryRows.filter((row) => {
      const attempt = finiteNumber(row['tags[pacemate.provider.attempt,number]']);
      const count = finiteNumber(row['count()']);
      return Number.isInteger(attempt) && attempt >= 1 && count !== null && count >= 0;
    });
    if (attemptRows.length === retryRows.length) {
      const attemptsObserved = sumRows(attemptRows, 'count()');
      const retriesObserved = attemptRows
        .filter((row) => row['tags[pacemate.provider.attempt,number]'] > 1)
        .reduce((total, row) => total + row['count()'], 0);
      if (attemptsObserved !== null) {
        evidence.retries = {
          value: retriesObserved,
          sampleCount: attemptsObserved,
          label: 'Retries (span attempts)',
          source: 'Sentry spans',
          detail: `${retriesObserved} retry attempts across ${attemptsObserved} provider-attempt spans.`,
          description: `${retriesObserved} retry attempts across ${attemptsObserved} provider spans, derived from the explicit attempt attribute.`,
        };
      }
    }
  }

  if (project.spanKind === 'haven' && !queryErrors.fallbackSpans && fallbackRows.length === 1) {
    const fallbackCount = finiteNumber(fallbackRows[0]['count()']);
    if (fallbackCount !== null) {
      evidence.fallbacks = {
        value: fallbackCount,
        label: 'Fallback spans',
        source: 'Sentry spans',
        detail: `${fallbackCount} prediction spans matched the explicit fallback=true filter.`,
        description: 'Count from an explicit Sentry filter for prediction spans tagged as fallback; separate from the custom fallback metric.',
      };
    }
  }

  return evidence;
}

function buildSpanMetricEvidenceStatus(project, queryResults, evidence) {
  const statusFor = (queryKey, evidenceKey) => {
    if (queryResults[queryKey]?.error) return 'unavailable';
    return Number.isFinite(evidence[evidenceKey]?.value) ? 'observed' : 'no-data';
  };
  if (project.spanKind === 'humanlayer') {
    return {
      aiRequests: statusFor('spanSummary', 'aiRequests'),
      p95DurationMs: statusFor('spanSummary', 'p95DurationMs'),
      operations: statusFor('spanSummary', 'operations'),
      p95OperationDurationMs: statusFor('spanSummary', 'p95OperationDurationMs'),
      reportedTokens: statusFor('spanSummary', 'reportedTokens'),
      retries: statusFor('spanRetries', 'retries'),
    };
  }
  if (project.spanKind === 'pacemate') {
    return { retries: statusFor('spanRetries', 'retries') };
  }
  if (project.spanKind === 'haven') return { fallbacks: statusFor('fallbackSpans', 'fallbacks') };
  return {};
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
    spanEvidence: {
      status: 'unavailable',
      source: 'Sentry spans dataset',
      signals: [],
      breakdown: [],
      modelActivity: { status: 'unavailable', note: 'Model-span activity could not be queried.' },
      notes: [],
    },
    spanMetricEvidence: {},
    spanMetricEvidenceStatus: {},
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
  for (const [key, query, fields] of [
    ['spanSummary', project.spanSummaryQuery, project.spanSummaryFields],
    ['spanRetries', project.retrySpanQuery, project.retrySpanFields],
    ['fallbackSpans', project.fallbackSpanQuery, project.fallbackSpanFields],
  ]) {
    if (query && fields?.length) {
      plans.push({ key, project: project.slug, dataset: 'spans', fields, query });
    }
  }
  const settled = await Promise.all(plans.map(async (plan) => {
    try {
      const rows = await queryFn({
        project: plan.project,
        dataset: plan.dataset,
        fields: plan.fields,
        query: plan.query,
        period,
        key: plan.key,
      });
      return { key: plan.key, rows };
    } catch {
      return { key: plan.key, error: true, rows: [] };
    }
  }));
  const result = Object.fromEntries(settled.map(({ key, ...value }) => [key, value]));
  const metricRows = result.metrics?.rows ?? [];
  const spanRows = result.spans?.rows ?? [];
  const spanSummaryRows = result.spanSummary?.rows ?? [];
  const retryRows = result.spanRetries?.rows ?? [];
  const fallbackRows = result.fallbackSpans?.rows ?? [];
  const metrics = result.metrics?.error ? emptyMetrics() : aggregateMetrics(metricRows, metricFields);
  const metricHasData = hasMetricValue(metrics);
  const operationBreakdown = project.spanKind === 'haven' && !result.metrics?.error
    ? buildHavenOperationMetrics(metricRows)
    : [];
  const spanEvidence = buildEvidence(project, spanRows, result.spans?.error === true);
  const spanMetricEvidence = buildSpanMetricEvidence(
    project,
    spanSummaryRows,
    retryRows,
    fallbackRows,
    {
      spanSummary: result.spanSummary?.error === true,
      spanRetries: result.spanRetries?.error === true,
      fallbackSpans: result.fallbackSpans?.error === true,
    },
  );
  const spanMetricEvidenceStatus = buildSpanMetricEvidenceStatus(project, result, spanMetricEvidence);
  const spanHasData = spanEvidence.status === 'observed';
  const metricFailed = result.metrics?.error === true;
  const spanFailed = result.spans?.error === true;
  const spanMetricEvidenceFailed = Object.values(spanMetricEvidenceStatus).some((state) => state === 'unavailable');
  const anyQueryFailed = metricFailed || spanFailed || spanMetricEvidenceFailed;
  const spanMetricHasData = Object.values(spanMetricEvidence).some((item) => Number.isFinite(item.value));
  const hasData = metricHasData || spanHasData || spanMetricHasData || operationBreakdown.length > 0;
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
    spanMetricEvidence,
    spanMetricEvidenceStatus,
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
