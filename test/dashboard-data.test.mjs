import test from 'node:test';
import assert from 'node:assert/strict';
import { PROJECTS, queryProject } from '../dashboard/data.mjs';

const humanlayer = PROJECTS.find((project) => project.slug === 'humanlayer');
const docgrity = PROJECTS.find((project) => project.slug === 'docgrity-vscode');
const haven = PROJECTS.find((project) => project.slug === 'project-haven');
const pacemate = PROJECTS.find((project) => project.slug === 'pacemate');

function metricRow(overrides = {}) {
  return {
    'sum(value,aobs.ai.requests,counter,none)': null,
    'count_if(`app:humanlayer`,value,aobs.ai.request.duration,distribution,millisecond)': 0,
    'p95(value,aobs.ai.request.duration,distribution,millisecond)': null,
    'sum(value,aobs.operations,counter,none)': null,
    'count_if(`app:humanlayer`,value,aobs.operation.duration,distribution,millisecond)': 0,
    'p95(value,aobs.operation.duration,distribution,millisecond)': null,
    'sum(value,aobs.ai.tokens,counter,none)': null,
    'sum(value,aobs.ai.retries,counter,none)': null,
    'sum(value,aobs.fallbacks,counter,none)': null,
    ...overrides,
  };
}

test('HumanLayer span evidence remains live when its whole-agent metric series is absent', async () => {
  const plans = [];
  const result = await queryProject(humanlayer, '24h', async (plan) => {
    plans.push(plan);
    if (plan.dataset === 'tracemetrics') return [metricRow()];
    return [
      {
        'gen_ai.operation.type': 'agent',
        'gen_ai.agent.name': 'security',
        'humanlayer.agent.decision': 'abstain',
        'span.status': 'ok',
        'failure_rate()': 0,
        'failure_count()': 0,
        'count()': 100,
        'p50(span.duration)': 64000,
        'p95(span.duration)': 65000,
      },
      {
        'gen_ai.operation.type': 'ai_client',
        'gen_ai.request.model': 'gemma2:2b',
        'span.status': 'ok',
        'failure_rate()': 0,
        'failure_count()': 0,
        'count()': 100,
        'p50(span.duration)': 63000,
        'p95(span.duration)': 64000,
        'sum(gen_ai.usage.input_tokens)': 108542,
        'sum(gen_ai.usage.output_tokens)': 101227,
      },
      {
        'gen_ai.operation.type': 'tool',
        'gen_ai.tool.name': 'retrieve_security_policy',
        'span.status': 'ok',
        'failure_rate()': 0,
        'failure_count()': 0,
        'count()': 100,
        'p50(span.duration)': 0.02,
        'p95(span.duration)': 0.04,
      },
    ];
  });

  assert.equal(result.status, 'live');
  assert.equal(result.metricStatus, 'no-data');
  assert.equal(result.metrics.operations, null);
  assert.equal(result.spanEvidence.status, 'observed');
  assert.deepEqual(result.spanEvidence.signals.map(({ label, value }) => [label, value]), [
    ['Agent invocations', 100],
    ['Agent failure rate', 0],
    ['Provider model-call spans', 100],
    ['Model-call failure rate', 0],
    ['Tool invocations', 100],
    ['Tool failure rate', 0],
    ['Provider-reported input tokens', 108542],
    ['Provider-reported output tokens', 101227],
  ]);
  assert.ok(result.spanEvidence.breakdown.some((row) => row.label === 'abstain'));
  assert.ok(result.spanEvidence.breakdown.every((row) => row.failureRate === 0));
  assert.ok(result.spanEvidence.breakdown.every((row) => Number.isFinite(row.durationP50Ms)));
  assert.equal(result.spanEvidence.modelActivity.status, 'observed');
  assert.ok(plans.every((plan) => !plan.query.includes('sentry.environment:')));
});

test('HumanLayer displays an allowlisted local comparison model', async () => {
  const result = await queryProject(humanlayer, '24h', async ({ dataset }) => (
    dataset === 'tracemetrics'
      ? [metricRow()]
      : [{
          'gen_ai.operation.type': 'ai_client',
          'gen_ai.request.model': 'llama3.1:8b',
          'span.status': 'ok',
          'failure_rate()': 0,
          'failure_count()': 0,
          'count()': 1,
          'p50(span.duration)': 500,
          'p95(span.duration)': 500,
          'sum(gen_ai.usage.input_tokens)': 100,
          'sum(gen_ai.usage.output_tokens)': 20,
        }]
  ));

  assert.equal(result.spanEvidence.breakdown[0].label, 'llama3.1:8b');
  assert.equal(result.spanEvidence.breakdown[0].inputTokens, 100);
  assert.equal(result.spanEvidence.breakdown[0].outputTokens, 20);
});

test('HumanLayer fills missing custom metric cards from separate aggregate span queries', async () => {
  const result = await queryProject(humanlayer, '24h', async ({ key }) => {
    if (key === 'metrics') return [metricRow()];
    if (key === 'spanSummary') {
      return [
        { 'gen_ai.operation.type': 'agent', 'count()': 12, 'p50(span.duration)': 500, 'p95(span.duration)': 600 },
        { 'gen_ai.operation.type': 'ai_client', 'count()': 11, 'p50(span.duration)': 250, 'p95(span.duration)': 300, 'sum(gen_ai.usage.input_tokens)': 100, 'sum(gen_ai.usage.output_tokens)': 20 },
      ];
    }
    if (key === 'spanRetries') return [{ 'tags[humanlayer.retry.attempt,number]': 1, 'count()': 11 }];
    if (key === 'spans') return [{ 'gen_ai.operation.type': 'agent', 'span.status': 'ok', 'count()': 12 }];
    return [];
  });

  assert.equal(result.metrics.operations, null);
  assert.equal(result.metrics.p95OperationDurationMs, null);
  assert.equal(result.metrics.reportedTokens, null);
  assert.equal(result.metrics.retries, null);
  assert.deepEqual(
    Object.fromEntries(Object.entries(result.spanMetricEvidence).map(([key, item]) => [key, item.value])),
    {
      operations: 12,
      p95OperationDurationMs: 600,
      aiRequests: 11,
      p95DurationMs: 300,
      reportedTokens: 120,
      retries: 0,
    },
  );
  assert.equal(result.spanMetricEvidenceStatus.retries, 'observed');
  assert.equal(result.spanMetricEvidence.retries.sampleCount, 11);
  assert.match(result.spanMetricEvidence.retries.description, /explicit attempt attribute/);
});

test('Docgrity sums recorded scan attributes and span count without inventing token usage', async () => {
  const result = await queryProject(docgrity, '24h', async ({ dataset }) => (
    dataset === 'tracemetrics'
      ? []
      : [{
          'span.op': 'docgrity.scan',
          'span.status': 'ok',
          'failure_rate()': 0,
          'failure_count()': 0,
          'count()': 100,
          'p50(span.duration)': 55,
          'p95(span.duration)': 123,
          'tags[docgrity.scan.engine,string]': 'no-agent',
          'tags[docgrity.scan.status,string]': 'success',
          'sum(tags[docgrity.scan.finding_count,number])': 200,
          'sum(tags[docgrity.scan.document_count,number])': 400,
          'sum(tags[docgrity.scan.pair_count,number])': 500,
        }]
  ));

  assert.equal(result.status, 'live');
  assert.equal(result.metricStatus, 'no-data');
  assert.deepEqual(result.spanEvidence.signals.map(({ label, value }) => [label, value]), [
    ['Scan spans', 100],
    ['Scan failure rate', 0],
    ['Findings surfaced', 200],
    ['Documents scanned', 400],
    ['Candidate pairs evaluated', 500],
    ['Scan p95 duration', 123],
  ]);
  assert.equal(result.spanEvidence.modelActivity.status, 'no-data');
  assert.match(result.spanEvidence.notes[0], /explicit no-agent mode/);
  assert.equal(result.spanEvidence.breakdown[0].label, 'no-agent');
  assert.equal(result.spanEvidence.breakdown[0].scanStatus, 'success');
  assert.equal(result.metrics.reportedTokens, null);
});

test('Haven preserves every operation metric row and keeps span stages separate', async () => {
  const result = await queryProject(haven, '24h', async ({ dataset, fields }) => {
    if (dataset === 'spans') {
      return [
        { 'span.op': 'haven.prediction', 'span.status': 'ok', 'tags[haven.operation,string]': 'fire_prediction', 'failure_rate()': 0, 'failure_count()': 0, 'count()': 100, 'p50(span.duration)': 35, 'p95(span.duration)': 41.2 },
        { 'span.op': 'haven.ffdi', 'span.status': 'ok', 'tags[haven.operation,string]': 'ffdi_calculation', 'failure_rate()': 0, 'failure_count()': 0, 'count()': 100, 'p50(span.duration)': 0.4, 'p95(span.duration)': 0.58 },
        { 'span.op': 'haven.ml.inference', 'span.status': 'ok', 'tags[haven.operation,string]': 'xgboost_prediction', 'failure_rate()': 0, 'failure_count()': 0, 'count()': 100, 'p50(span.duration)': 5, 'p95(span.duration)': 6.2 },
      ];
    }
    assert.ok(fields.includes('operation'));
    return [
      { operation: 'fire_prediction', 'sum(value,aobs.operations,counter,none)': 100, 'count_if(`app:project-haven`,value,aobs.operation.duration,distribution,millisecond)': 100, 'p95(value,aobs.operation.duration,distribution,millisecond)': 41.1 },
      { operation: 'ffdi_calculation', 'sum(value,aobs.operations,counter,none)': 100, 'count_if(`app:project-haven`,value,aobs.operation.duration,distribution,millisecond)': 100, 'p95(value,aobs.operation.duration,distribution,millisecond)': 0.59 },
      { operation: 'xgboost_prediction', 'sum(value,aobs.operations,counter,none)': 100, 'count_if(`app:project-haven`,value,aobs.operation.duration,distribution,millisecond)': 100, 'p95(value,aobs.operation.duration,distribution,millisecond)': 6.1 },
    ];
  });

  assert.equal(result.status, 'live');
  assert.equal(result.metrics.operations, 300);
  assert.equal(result.operationBreakdown.length, 3);
  assert.deepEqual(result.operationBreakdown.map((row) => row.label), [
    'fire_prediction',
    'ffdi_calculation',
    'xgboost_prediction',
  ]);
  assert.equal(result.spanEvidence.breakdown.length, 3);
  assert.deepEqual(result.spanEvidence.breakdown.map((row) => row.label), [
    'Prediction requests',
    'FFDI calculations',
    'XGBoost inferences',
  ]);
  assert.equal(result.spanEvidence.modelActivity.status, 'no-data');
  assert.match(result.spanEvidence.notes[0], /deterministic FFDI and conventional XGBoost/);
  assert.equal(result.metrics.aiRequests, null);
});

test('Haven includes GenAI stages separately from prediction spans', async () => {
  const result = await queryProject(haven, '24h', async ({ dataset }) => (
    dataset === 'spans'
      ? [
          { 'span.op': 'gen_ai.chat', 'span.status': 'ok', 'tags[haven.operation,string]': 'grant_research', 'gen_ai.request.model': 'llama3.1:8b', 'failure_rate()': 0, 'failure_count()': 0, 'count()': 3, 'p50(span.duration)': 800, 'p95(span.duration)': 1200, 'sum(gen_ai.usage.input_tokens)': 450, 'sum(gen_ai.usage.output_tokens)': 60 },
          { 'span.op': 'haven.prediction', 'span.status': 'ok', 'tags[haven.operation,string]': 'fire_prediction', 'failure_rate()': 0, 'failure_count()': 0, 'count()': 7, 'p50(span.duration)': 30, 'p95(span.duration)': 40 },
        ]
      : []
  ));

  assert.equal(result.status, 'live');
  assert.equal(result.spanEvidence.modelActivity.status, 'observed');
  assert.deepEqual(result.spanEvidence.signals.map(({ label, value }) => [label, value]), [
    ['Prediction requests', 7],
    ['Prediction failure rate', 0],
    ['GenAI requests', 3],
    ['GenAI failure rate', 0],
    ['Provider-reported input tokens', 450],
    ['Provider-reported output tokens', 60],
  ]);
  assert.equal(result.spanEvidence.breakdown[0].label, 'Grant research');
  assert.equal(result.spanEvidence.breakdown[0].model, 'llama3.1:8b');
  assert.equal(result.spanEvidence.breakdown[0].inputTokens, 450);
});

test('Haven shows zero fallbacks only when an explicit fallback span query returns zero', async () => {
  const result = await queryProject(haven, '24h', async ({ key }) => {
    if (key === 'metrics') return [metricRow({ 'sum(value,aobs.operations,counter,none)': 1 })];
    if (key === 'spans') {
      return [{ 'span.op': 'haven.prediction', 'span.status': 'ok', 'tags[haven.operation,string]': 'fire_prediction', 'count()': 1 }];
    }
    if (key === 'fallbackSpans') return [{ 'count()': 0 }];
    return [];
  });

  assert.equal(result.metrics.fallbacks, null);
  assert.equal(result.spanMetricEvidence.fallbacks.value, 0);
  assert.equal(result.spanMetricEvidenceStatus.fallbacks, 'observed');
  assert.match(result.spanMetricEvidence.fallbacks.detail, /0 prediction spans/);
});

test('PaceMate exposes safe provider error categories and separates app success from provider failure', async () => {
  const result = await queryProject(pacemate, '24h', async ({ dataset }) => (
    dataset === 'spans'
      ? [
          { 'span.op': 'text_completion phi3', 'span.status': 'internal_error', 'error.type': 'timeout', 'http.response.status_code': null, 'failure_rate()': 1, 'failure_count()': 98, 'count()': 98, 'p50(span.duration)': 2002, 'p95(span.duration)': 2006.2, 'gen_ai.system': 'ollama', 'gen_ai.request.model': 'phi3', 'tags[pacemate.provider.timeout_ms,number]': 15000 },
          { 'span.op': 'text_completion phi3', 'span.status': 'internal_error', 'error.type': 'http_5xx', 'http.response.status_code': 500, 'failure_rate()': 1, 'failure_count()': 2, 'count()': 2, 'p50(span.duration)': 25, 'p95(span.duration)': 27 },
          { 'span.op': 'pacemate.speech_analysis', 'span.status': 'ok', 'failure_rate()': 0, 'failure_count()': 0, 'count()': 100, 'p50(span.duration)': 2002, 'p95(span.duration)': 2008, 'tags[pacemate.feedback.source,string]': 'rule_based', 'tags[pacemate.ai.fallback,boolean]': true },
        ]
      : []
  ));

  assert.equal(result.status, 'live');
  assert.equal(result.spanEvidence.modelActivity.status, 'observed');
  assert.deepEqual(result.spanEvidence.signals.map(({ label, value }) => [label, value]), [
    ['Speech-analysis spans', 100],
    ['Provider-attempt spans', 100],
    ['Application failure rate', 0],
    ['Provider failure rate', 100],
    ['Rule-based fallback spans', 100],
    ['Fallback workflow failure rate', 0],
  ]);
  assert.equal(result.spanEvidence.breakdown[1].label, 'timeout');
  assert.equal(result.spanEvidence.breakdown[2].label, 'http_5xx');
  assert.equal(result.spanEvidence.breakdown[2].httpStatus, 500);
  assert.equal(result.spanEvidence.breakdown[1].failureCount, 98);
  assert.equal(result.spanEvidence.breakdown[1].timeoutMs, 15000);
  assert.equal(result.metrics.aiRequests, null);
});

test('unexpected Sentry breakdown labels and statuses are replaced before returning aggregates', async () => {
  const result = await queryProject(haven, '24h', async ({ dataset }) => (
    dataset === 'spans'
      ? [{
          'span.op': 'tenant-42/private-operation',
          'span.status': 'customer@example.test',
          'count()': 1,
          'p95(span.duration)': 12,
        }]
      : [{
          operation: 'tenant-42/private-operation',
          'sum(value,aobs.operations,counter,none)': 1,
          'count_if(`app:project-haven`,value,aobs.operation.duration,distribution,millisecond)': 1,
          'p95(value,aobs.operation.duration,distribution,millisecond)': 12,
        }]
  ));

  const response = JSON.stringify(result);
  assert.equal(result.spanEvidence.breakdown[0].label, 'Other stage');
  assert.equal(result.spanEvidence.breakdown[0].status, 'unknown');
  assert.equal(result.operationBreakdown[0].label, 'Other');
  assert.ok(!response.includes('tenant-42'));
  assert.ok(!response.includes('customer@example.test'));
});

test('no rows are represented as no-data, never as numeric zero', async () => {
  const result = await queryProject(humanlayer, '1h', async () => []);
  assert.equal(result.status, 'no-data');
  assert.equal(result.metricStatus, 'no-data');
  assert.equal(result.metrics.aiRequests, null);
  assert.equal(result.spanEvidence.status, 'no-data');
  assert.equal(result.spanEvidence.modelActivity.status, 'no-data');
});

test('span query plans request native failure rates and percentile latency', () => {
  for (const project of [humanlayer, docgrity, haven, pacemate]) {
    assert.ok(project.spanFields.includes('failure_rate()'), `${project.slug} requests failure_rate()`);
    assert.ok(project.spanFields.includes('failure_count()'), `${project.slug} requests failure_count()`);
    assert.ok(project.spanFields.includes('p50(span.duration)'), `${project.slug} requests p50 latency`);
    assert.ok(project.spanFields.includes('p95(span.duration)'), `${project.slug} requests p95 latency`);
  }
  assert.match(docgrity.spanQuery, /span\.op:gen_ai\.chat/);
  assert.match(haven.spanQuery, /span\.op:gen_ai\.chat/);
  assert.ok(pacemate.spanFields.includes('error.type'));
  assert.ok(pacemate.spanFields.includes('http.response.status_code'));
  assert.ok(humanlayer.retrySpanFields.includes('tags[humanlayer.retry.attempt,number]'));
  assert.ok(pacemate.retrySpanFields.includes('tags[pacemate.provider.attempt,number]'));
  assert.match(haven.fallbackSpanQuery, /haven\.prediction\.fallback,boolean\]:true/);
});

test('a failed span query does not hide available custom metric data', async () => {
  const result = await queryProject(humanlayer, '24h', async ({ dataset }) => {
    if (dataset === 'spans') throw new Error('redacted test error');
    return [metricRow({ 'sum(value,aobs.ai.requests,counter,none)': 1 })];
  });

  assert.equal(result.status, 'partial');
  assert.equal(result.metricStatus, 'observed');
  assert.equal(result.metrics.aiRequests, 1);
  assert.equal(result.spanEvidence.status, 'unavailable');
  assert.equal(result.spanEvidence.modelActivity.status, 'unavailable');
  assert.equal(result.spanError, 'Span query unavailable; no value was substituted.');
});
