import { createHash, timingSafeEqual } from 'node:crypto';
import {
  findSeerProject,
  issueBelongsToProject,
  isValidSeerIssueId,
  isValidSeerShortId,
  normalizeIssueList,
  normalizeSeerAnalysisState,
  normalizeSeerRepositoryStatus,
  seerRepositoryArguments,
  SEER_PROJECTS,
} from './seer.mjs';

const ORGANIZATION = 'org-e1';
const API_ROOT = 'https://de.sentry.io/api/0';
const MAX_BODY_BYTES = 4096;
const ANALYSIS_COOLDOWN_MS = 60_000;
const lastAnalysisAt = new Map();
const activeAnalyses = new Set();

function jsonResponse(body, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    },
  });
}

function sha256(value) {
  return createHash('sha256').update(value, 'utf8').digest();
}

function hasValidAccessKey(request, expectedAccessKey) {
  if (typeof expectedAccessKey !== 'string' || expectedAccessKey.length === 0) return false;
  const match = /^Bearer ([^\s]{1,2048})$/.exec(request.headers.get('authorization') ?? '');
  if (!match) return false;
  return timingSafeEqual(sha256(match[1]), sha256(expectedAccessKey));
}

function isSameOrigin(request) {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

function checkRequest(request, method, { token, accessKey }) {
  if (request.method !== method) return jsonResponse({ error: 'Method not allowed' }, 405);
  if (!isValidServerToken(token) || !isValidAccessKey(accessKey)) {
    return jsonResponse({ error: 'Public Seer access is not configured for this deployment.' }, 503);
  }
  if (!isSameOrigin(request)) return jsonResponse({ error: 'Same-origin requests only.' }, 403);
  if (!hasValidAccessKey(request, accessKey)) return jsonResponse({ error: 'A valid dashboard access key is required.' }, 401);
  return null;
}

async function readJsonBody(request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error('invalid_json');
  const chunks = [];
  let byteLength = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    byteLength += value.byteLength;
    if (byteLength > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new Error('body_too_large');
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new Error('invalid_json');
  }
}

function sentryHeaders(token) {
  return {
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

function issueDetailUrl(issueId) {
  const url = new URL(`${API_ROOT}/organizations/${ORGANIZATION}/issues/${issueId}/`);
  url.searchParams.append('collapse', 'stats');
  url.searchParams.append('collapse', 'tags');
  url.searchParams.append('collapse', 'release');
  return url;
}

function autofixUrl(issueId) {
  return `${API_ROOT}/organizations/${ORGANIZATION}/issues/${issueId}/autofix/`;
}

function createSentryFetcher({ token, fetchImpl }) {
  return async function fetchSentry(url, options = {}) {
    return fetchImpl(url, {
      ...options,
      headers: { ...sentryHeaders(token), ...options.headers },
      cache: 'no-store',
      signal: AbortSignal.timeout(25_000),
    });
  };
}

async function verifyIssue(fetchSentry, projectSlug, issueId, shortId, requireUnresolved) {
  if (!findSeerProject(projectSlug) || !isValidSeerIssueId(issueId) || !isValidSeerShortId(shortId)) {
    return { response: jsonResponse({ error: 'Invalid project or issue identifier.' }, 400) };
  }

  let response;
  try {
    response = await fetchSentry(issueDetailUrl(issueId));
  } catch {
    return { response: jsonResponse({ error: 'Sentry could not verify this issue.' }, 502) };
  }

  if (response.status === 404) {
    return { response: jsonResponse({ error: 'The issue was not found in the selected project.' }, 404) };
  }
  if (!response.ok) {
    return { response: jsonResponse({ error: 'Sentry could not verify this issue.' }, 502) };
  }

  let issue;
  try {
    issue = await response.json();
  } catch {
    return { response: jsonResponse({ error: 'Sentry returned an invalid issue record.' }, 502) };
  }

  if (!issueBelongsToProject(issue, projectSlug, shortId)) {
    return { response: jsonResponse({ error: 'The issue does not match the selected project.' }, 404) };
  }
  if (requireUnresolved && issue.status !== 'unresolved') {
    return { response: jsonResponse({ error: 'Only unresolved issues can start a Seer analysis.' }, 409) };
  }

  return { issue };
}

function issueListUrl(projectSlug) {
  const url = new URL(`${API_ROOT}/organizations/${ORGANIZATION}/issues/`);
  url.searchParams.set('project', projectSlug);
  url.searchParams.set('query', 'is:unresolved');
  url.searchParams.set('limit', '10');
  url.searchParams.set('sort', 'recommended');
  url.searchParams.append('collapse', 'stats');
  return url;
}

export function createSeerIssuesHandler({
  token = process.env.SENTRY_SEER_USER_TOKEN,
  accessKey = process.env.SEER_ACCESS_KEY,
  fetchImpl = fetch,
} = {}) {
  const fetchSentry = createSentryFetcher({ token, fetchImpl });

  return async function handleSeerIssues(request) {
    const rejected = checkRequest(request, 'GET', { token, accessKey });
    if (rejected) return rejected;

    const projects = await Promise.all(SEER_PROJECTS.map(async (project) => {
      const issueRequest = fetchSentry(issueListUrl(project.slug))
        .then(async (response) => {
          if (!response.ok) throw new Error('issue_list_unavailable');
          return normalizeIssueList(await response.json());
        });
      const repositoryRequest = fetchSentry(new URL(seerRepositoryArguments(project.slug)[1], `${API_ROOT}/`))
        .then(async (response) => response.ok
          ? normalizeSeerRepositoryStatus(project.slug, await response.json()).state
          : 'unavailable')
        .catch(() => 'unavailable');
      const [issuesResult, repositoryResult] = await Promise.allSettled([issueRequest, repositoryRequest]);

      return {
        slug: project.slug,
        name: project.name,
        issueState: issuesResult.status === 'fulfilled' ? 'observed' : 'unavailable',
        issues: issuesResult.status === 'fulfilled' ? issuesResult.value : [],
        seerRepositories: repositoryResult.status === 'fulfilled' ? repositoryResult.value : 'unavailable',
      };
    }));

    return jsonResponse({ fetchedAt: new Date().toISOString(), projects });
  };
}

export function createSeerAnalyzeHandler({
  token = process.env.SENTRY_SEER_USER_TOKEN,
  accessKey = process.env.SEER_ACCESS_KEY,
  fetchImpl = fetch,
} = {}) {
  const fetchSentry = createSentryFetcher({ token, fetchImpl });

  return async function handleSeerAnalyze(request) {
    const rejected = checkRequest(request, 'POST', { token, accessKey });
    if (rejected) return rejected;
    if (!String(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) {
      return jsonResponse({ error: 'Expected application/json.' }, 415);
    }

    let body;
    try {
      body = await readJsonBody(request);
    } catch (error) {
      return jsonResponse({ error: error.message === 'body_too_large' ? 'Request body is too large.' : 'Invalid JSON body.' },
        error.message === 'body_too_large' ? 413 : 400);
    }

    if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some((key) => !['project', 'issueId', 'issue'].includes(key))) {
      return jsonResponse({ error: 'Expected project, issueId, and issue fields only.' }, 400);
    }

    const { project: projectSlug, issueId, issue: shortId } = body;
    const verified = await verifyIssue(fetchSentry, projectSlug, issueId, shortId, true);
    if (verified.response) return verified.response;

    const analysisKey = `${projectSlug}\u0000${issueId}`;
    if (activeAnalyses.has(analysisKey)) {
      return jsonResponse({ error: 'Seer analysis is already starting for this issue.' }, 409);
    }
    const lastStartedAt = lastAnalysisAt.get(analysisKey) ?? 0;
    if (Date.now() - lastStartedAt < ANALYSIS_COOLDOWN_MS) {
      return jsonResponse({ error: 'Wait briefly before requesting another analysis for this issue.' }, 429);
    }

    activeAnalyses.add(analysisKey);
    try {
      try {
        const stateResponse = await fetchSentry(autofixUrl(issueId));
        if (stateResponse.ok) {
          const currentState = normalizeSeerAnalysisState(await stateResponse.json(), projectSlug, issueId, shortId);
          if (['running', 'completed'].includes(currentState.status)) {
            return jsonResponse(currentState);
          }
        } else if (stateResponse.status !== 404) {
          return jsonResponse({ error: 'Sentry could not check the existing Seer state.' }, 502);
        }
      } catch {
        return jsonResponse({ error: 'Sentry could not check the existing Seer state.' }, 502);
      }

      try {
        const response = await fetchSentry(autofixUrl(issueId), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            step: 'root_cause',
            stopping_point: 'root_cause',
            referrer: 'api.ai_observability_lab',
          }),
        });
        if (response.status === 409) {
          return jsonResponse({ error: 'Sentry already has a Seer run for this issue. Refresh its status before retrying.' }, 409);
        }
        if (!response.ok) {
          return jsonResponse({ error: 'Sentry could not start root-cause analysis.' }, 502);
        }

        lastAnalysisAt.set(analysisKey, Date.now());
        return jsonResponse({
          project: projectSlug,
          issue: shortId,
          issueId,
          status: 'running',
          analysisText: 'Sentry Seer is starting root-cause analysis.',
        }, 202);
      } catch {
        return jsonResponse({ error: 'Sentry could not start root-cause analysis.' }, 502);
      }
    } finally {
      activeAnalyses.delete(analysisKey);
    }
  };
}

export function createSeerStatusHandler({
  token = process.env.SENTRY_SEER_USER_TOKEN,
  accessKey = process.env.SEER_ACCESS_KEY,
  fetchImpl = fetch,
} = {}) {
  const fetchSentry = createSentryFetcher({ token, fetchImpl });

  return async function handleSeerStatus(request) {
    const rejected = checkRequest(request, 'GET', { token, accessKey });
    if (rejected) return rejected;

    const url = new URL(request.url);
    const projectSlug = url.searchParams.get('project') ?? '';
    const issueId = url.searchParams.get('issueId') ?? '';
    const shortId = url.searchParams.get('issue') ?? '';
    const verified = await verifyIssue(fetchSentry, projectSlug, issueId, shortId, false);
    if (verified.response) return verified.response;

    try {
      const response = await fetchSentry(autofixUrl(issueId));
      if (response.status === 404) {
        return jsonResponse({
          project: projectSlug,
          issue: shortId,
          issueId,
          status: 'running',
          analysisText: 'Waiting for Sentry Seer to initialize the analysis run.',
        });
      }
      if (!response.ok) return jsonResponse({ error: 'Sentry Seer status is unavailable.' }, 502);
      return jsonResponse(normalizeSeerAnalysisState(await response.json(), projectSlug, issueId, shortId));
    } catch {
      return jsonResponse({ error: 'Sentry Seer status is unavailable.' }, 502);
    }
  };
}

export function isPublicSeerConfigured({
  token = process.env.SENTRY_SEER_USER_TOKEN,
  accessKey = process.env.SEER_ACCESS_KEY,
} = {}) {
  return isValidServerToken(token) && isValidAccessKey(accessKey);
}

function isValidServerToken(token) {
  return typeof token === 'string' && token.trim().length > 0;
}

export function isValidAccessKey(accessKey) {
  return typeof accessKey === 'string' && /^[\x21-\x7E]{32,2048}$/.test(accessKey);
}

export const seerApiInternals = Object.freeze({ issueListUrl, issueDetailUrl, autofixUrl });
