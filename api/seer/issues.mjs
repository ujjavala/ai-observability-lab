import { createSeerIssuesHandler } from '../../dashboard/seer-api.mjs';

const handleSeerIssues = createSeerIssuesHandler();

export async function GET(request) {
  return handleSeerIssues(request);
}
