import { createSeerStatusHandler } from '../../dashboard/seer-api.mjs';

const handleSeerStatus = createSeerStatusHandler();

export async function GET(request) {
  return handleSeerStatus(request);
}
