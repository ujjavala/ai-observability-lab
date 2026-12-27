import { isPublicSeerConfigured } from '../dashboard/seer-api.mjs';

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

export function createHealthHandler({ seerConfigured = isPublicSeerConfigured() } = {}) {
  return async function handleHealth(request) {
    if (request.method !== 'GET') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }
    return jsonResponse({
      ok: true,
      source: 'Vercel Sentry aggregate API',
      seerIssueAnalysis: seerConfigured,
      seerAccessRequired: false,
    });
  };
}

export async function GET(request) {
  return createHealthHandler()(request);
}