import type { ApiRequest, ApiResponse } from '../_shared.js';
import { handleMidtransVerifyStatus } from '../_shared.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  await handleMidtransVerifyStatus(req, res);
}
