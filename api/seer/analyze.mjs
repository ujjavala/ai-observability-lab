import { createSeerAnalyzeHandler } from '../../dashboard/seer-api.mjs';

const handleSeerAnalyze = createSeerAnalyzeHandler();

export async function POST(request) {
  return handleSeerAnalyze(request);
}
