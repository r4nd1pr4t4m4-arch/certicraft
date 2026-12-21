import type { ApiRequest, ApiResponse } from '../_shared.js';
import { handleOgVerifyCard } from '../_shared.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  await handleOgVerifyCard(req, res);
}
