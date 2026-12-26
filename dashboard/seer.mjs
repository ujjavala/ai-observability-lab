import { PROJECTS } from './data.mjs';

const ORGANIZATION = 'org-e1';
const MAX_ISSUES_PER_PROJECT = 10;
const MAX_ANALYSIS_CHARS = 24_000;
const ISSUE_ID_PATTERN = /^[A-Z0-9]+(?:-[A-Z0-9]+)+$/i;
const NUMERIC_ID_PATTERN = /^\d{1,24}$/;
const SAFE_STATUSES = new Set(['unresolved', 'resolved', 'ignored', 'archived']);
const SAFE_LEVELS = new Set(['fatal', 'error', 'warning', 'info', 'debug']);
const SAFE_PRIORITIES = new Set(['high', 'normal', 'medium', 'low']);
const ALLOWED_SENTRY_HOSTS = new Set(['org-e1.sentry.io', 'sentry.io']);
const ISSUE_FIELDS = 'id,shortId,status,level,priority,count,userCount,permalink';

export const SEER_PROJECTS = Object.freeze(
  PROJECTS.map(({ slug, name }) => Object.freeze({ slug, name })),
);

export function findSeerProject(slug) {
  return SEER_PROJECTS.find((project) => project.slug === slug);
}

function requireProject(slug) {
  const project = findSeerProject(slug);
  if (!project) throw new Error('Unsupported Sentry project');
  return project;
}

export function isValidSeerIssueId(issueId) {
  return typeof issueId === 'string' && NUMERIC_ID_PATTERN.test(issueId);
}

export function isValidSeerShortId(shortId) {
  return typeof shortId === 'string' && shortId.length <= 128 && ISSUE_ID_PATTERN.test(shortId);
}

function normalizeCount(value) {
  const count = typeof value === 'number' ? value : Number(value);
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}

function safePermalink(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && ALLOWED_SENTRY_HOSTS.has(url.hostname)
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

export function normalizeIssueMetadata(issue) {
  if (!issue || typeof issue !== 'object') return null;
  const id = String(issue.id ?? '');
  const shortId = String(issue.shortId ?? '');
  if (!isValidSeerIssueId(id) || !isValidSeerShortId(shortId)) return null;

  const status = SAFE_STATUSES.has(issue.status) ? issue.status : 'unknown';
  const level = SAFE_LEVELS.has(issue.level) ? issue.level : 'unknown';
  const priority = SAFE_PRIORITIES.has(issue.priority) ? issue.priority : 'unknown';
  const userCount = normalizeCount(issue.userCount);

  return {
    id,
    shortId,
    status,
    level,
    priority,
    count: normalizeCount(issue.count),
    userCount,
    permalink: safePermalink(issue.permalink),
  };
}

function unwrapPayload(payload) {
  return payload && typeof payload === 'object' && Object.hasOwn(payload, 'body')
    ? payload.body
    : payload;
}

export function normalizeIssueList(payload) {
  const body = unwrapPayload(payload);
  const issues = Array.isArray(body)
    ? body
    : Array.isArray(body?.data)
      ? body.data
      : [];
  return issues.map(normalizeIssueMetadata).filter(Boolean).slice(0, MAX_ISSUES_PER_PROJECT);
}

export function issueBelongsToProject(issue, projectSlug, shortId) {
  const project = findSeerProject(projectSlug);
  return Boolean(
    project &&
    issue &&
    typeof issue === 'object' &&
    isValidSeerIssueId(String(issue.id ?? '')) &&
    String(issue.shortId ?? '') === shortId &&
    issue.project?.slug === project.slug
  );
}

export function issueListArguments(projectSlug) {
  const project = requireProject(projectSlug);
  return [
    'issue', 'list', `${ORGANIZATION}/${project.slug}`,
    '--query', 'is:unresolved',
    '--limit', String(MAX_ISSUES_PER_PROJECT),
    '--sort', 'recommended',
    '--fresh', '--json', '--fields', ISSUE_FIELDS,
  ];
}

export function seerStartArguments(projectSlug, issueId) {
  requireProject(projectSlug);
  if (!isValidSeerIssueId(issueId)) throw new Error('Invalid Sentry issue identifier');
  return [
    'api', `organizations/${ORGANIZATION}/issues/${issueId}/autofix/`,
    '--method', 'POST',
    '--data', JSON.stringify({
      step: 'root_cause',
      stopping_point: 'root_cause',
      referrer: 'api.ai_observability_lab',
    }),
    '--json',
  ];
}

export function seerStatusArguments(projectSlug, issueId) {
  requireProject(projectSlug);
  if (!isValidSeerIssueId(issueId)) throw new Error('Invalid Sentry issue identifier');
  return ['api', `organizations/${ORGANIZATION}/issues/${issueId}/autofix/`, '--json'];
}

export function seerRepositoryArguments(projectSlug) {
  const project = requireProject(projectSlug);
  return ['api', `projects/${ORGANIZATION}/${project.slug}/seer/repos/`, '--json'];
}

export function normalizeSeerRepositoryStatus(projectSlug, payload) {
  const project = requireProject(projectSlug);
  const body = unwrapPayload(payload);
  const repositories = Array.isArray(body)
    ? body
    : Array.isArray(body?.data)
      ? body.data
      : null;

  return {
    slug: project.slug,
    state: repositories === null ? 'unavailable' : repositories.length > 0 ? 'configured' : 'missing',
  };
}

function parseCliJson(output) {
  if (typeof output !== 'string') throw new Error('Sentry CLI returned no JSON output');
  return JSON.parse(output);
}

export async function listIssuesForProject(projectSlug, execute) {
  const project = requireProject(projectSlug);
  const output = await execute(issueListArguments(projectSlug), { timeoutMs: 25_000, maxBuffer: 128 * 1024 });
  const issues = normalizeIssueList(parseCliJson(output));
  return { slug: project.slug, name: project.name, state: 'observed', issues };
}

export async function listSeerRepositoryStatus(projectSlug, execute) {
  requireProject(projectSlug);
  const output = await execute(seerRepositoryArguments(projectSlug), { timeoutMs: 25_000, maxBuffer: 128 * 1024 });
  return normalizeSeerRepositoryStatus(projectSlug, parseCliJson(output));
}

export async function startSeerAnalysisWithCli(projectSlug, issueId, execute) {
  const project = requireProject(projectSlug);
  const output = await execute(seerStartArguments(projectSlug, issueId), {
    timeoutMs: 25_000,
    maxBuffer: 128 * 1024,
  });
  parseCliJson(output);
  return {
    project: project.slug,
    issueId,
    status: 'running',
  };
}

function normalizeRunStatus(value) {
  const status = typeof value === 'string' ? value.toUpperCase() : '';
  if (['COMPLETED', 'SUCCEEDED', 'SUCCESS'].includes(status)) return 'completed';
  if (['FAILED', 'ERROR', 'CANCELLED', 'CANCELED'].includes(status)) return 'failed';
  if (['PROCESSING', 'IN_PROGRESS', 'PENDING', 'QUEUED', 'RUNNING', 'STARTED', 'WAITING'].includes(status)) return 'running';
  return 'not_started';
}

function isRootCauseStep(step) {
  return step?.key === 'root_cause_analysis' ||
    step?.key === 'root_cause_analysis_processing' ||
    step?.type === 'root_cause_analysis';
}

function rootCauseDescriptions(autofix, payload) {
  const steps = Array.isArray(autofix?.steps) ? autofix.steps : [];
  const rootCauseSteps = steps.filter(isRootCauseStep);
  const rootCauseStep = [...rootCauseSteps].reverse().find((step) =>
    (Array.isArray(step?.causes) && step.causes.length > 0) ||
    (Array.isArray(step?.output?.causes) && step.output.causes.length > 0)) ??
    [...rootCauseSteps].reverse().find((step) =>
      Array.isArray(step?.causes) || Array.isArray(step?.output?.causes)) ?? rootCauseSteps.at(-1);
  const causes = Array.isArray(rootCauseStep?.causes)
    ? rootCauseStep.causes
    : Array.isArray(rootCauseStep?.output?.causes)
      ? rootCauseStep.output.causes
      : Array.isArray(autofix?.rootCauses)
        ? autofix.rootCauses
        : Array.isArray(payload?.rootCauses)
          ? payload.rootCauses
          : [];

  return causes
    .slice(0, 8)
    .map((cause) => typeof cause?.description === 'string' ? cause.description.trim() : '')
    .filter(Boolean);
}

export function normalizeSeerAnalysisState(payload, projectSlug, issueId, shortId) {
  const project = requireProject(projectSlug);
  if (!isValidSeerIssueId(issueId) || !isValidSeerShortId(shortId)) {
    throw new Error('Invalid Sentry issue identifier');
  }

  const body = unwrapPayload(payload);
  const autofix = body?.autofix && typeof body.autofix === 'object' ? body.autofix : body;
  const steps = Array.isArray(autofix?.steps) ? autofix.steps : [];
  const rootCauseStep = [...steps].reverse().find(isRootCauseStep);
  const status = normalizeRunStatus(rootCauseStep?.status ?? autofix?.status ?? body?.status);
  const descriptions = rootCauseDescriptions(autofix, body);
  let analysisText;

  if (status === 'completed') {
    analysisText = descriptions.length
      ? descriptions.map((description, index) => `${index + 1}. ${description}`).join('\n\n')
      : 'Seer completed root-cause analysis but returned no root-cause details.';
  } else if (status === 'failed') {
    analysisText = 'Sentry Seer could not complete root-cause analysis.';
  } else if (status === 'not_started') {
    analysisText = 'No Seer root-cause analysis state was found for this issue.';
  } else {
    analysisText = 'Sentry Seer is still analyzing this issue.';
  }

  if (analysisText.length > MAX_ANALYSIS_CHARS) {
    analysisText = `${analysisText.slice(0, MAX_ANALYSIS_CHARS)}\n… [analysis truncated]`;
  }

  return { project: project.slug, issue: shortId, issueId, status, analysisText };
}

export async function getSeerAnalysisStatusWithCli(projectSlug, issueId, shortId, execute) {
  const output = await execute(seerStatusArguments(projectSlug, issueId), {
    timeoutMs: 25_000,
    maxBuffer: 256 * 1024,
  });
  return normalizeSeerAnalysisState(parseCliJson(output), projectSlug, issueId, shortId);
}
