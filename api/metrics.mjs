import { collectSentryData, PROJECTS, readPeriod, unavailableProject } from '../dashboard/data.mjs';

const ORGANIZATION = 'org-e1';
const API_ROOT = 'https://de.sentry.io/api/0';
const CACHE_TTL_MS = 15_000;
const cache = new Map();
const inFlight = new Map();

function jsonResponse(body, status = 200, forceFresh = false) {
  return Response.json(body, {
    status,
    headers: {
      'Cache-Control': status === 200 && !forceFresh
        ? 'public, max-age=0, s-maxage=15, stale-while-revalidate=60'
        : 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    },
  });
}

function createQueryClient({ token, fetchImpl }) {
  return async function querySentry({ project, dataset, fields, query, period }) {
    if (!PROJECTS.some((knownProject) => knownProject.slug === project)) {
      throw new Error('Unknown project scope');
    }
    if (dataset !== 'tracemetrics' && dataset !== 'spans') {
      throw new Error('Unsupported Sentry dataset');
    }

    const url = new URL(`${API_ROOT}/organizations/${ORGANIZATION}/events/`);
    url.searchParams.set('dataset', dataset);
    url.searchParams.set('project', project);
    url.searchParams.set('statsPeriod', period);
    url.searchParams.set('query', query);
    for (const field of fields) url.searchParams.append('field', field);

    const response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      cache: 'no-store',
    });
    if (!response.ok) throw new Error(`Sentry API returned ${response.status}`);

    const payload = await response.json();
    return Array.isArray(payload?.data) ? payload.data : [];
  };
}

export function createMetricsHandler({ token, fetchImpl = fetch } = {}) {
  const querySentry = createQueryClient({ token, fetchImpl });

  return async function handleMetrics(request) {
    if (request.method !== 'GET') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }
    if (!token) {
      return jsonResponse({ error: 'Sentry access is not configured for this deployment.' }, 503);
    }

    const requestUrl = new URL(request.url);
    const period = readPeriod(requestUrl.searchParams.get('period'));
    const forceFresh = requestUrl.searchParams.get('refresh') === '1';
    const cached = forceFresh ? undefined : cache.get(period);
    if (cached && cached.expiresAt > Date.now()) return jsonResponse(cached.value);
    if (inFlight.has(period)) return jsonResponse(await inFlight.get(period), 200, forceFresh);

    const requestPromise = collectSentryData(period, querySentry)
      .catch(() => ({
        period,
        source: 'Sentry Explore metrics and spans datasets; aggregate data only',
        fetchedAt: new Date().toISOString(),
        projects: PROJECTS.map((project) => unavailableProject(
          project,
          'Sentry Explore query failed. Check project access and try again.'
        )),
      }))
      .then((data) => {
        cache.set(period, { value: data, expiresAt: Date.now() + CACHE_TTL_MS });
        return data;
      })
      .finally(() => inFlight.delete(period));

    inFlight.set(period, requestPromise);
    return jsonResponse(await requestPromise, 200, forceFresh);
  };
}

const handleMetrics = createMetricsHandler({ token: process.env.SENTRY_AUTH_TOKEN });

export async function GET(request) {
  return handleMetrics(request);
}
