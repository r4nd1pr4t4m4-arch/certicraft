import type { ApiRequest, ApiResponse } from '../_shared.js';
import { handleEmailSend } from '../_shared.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  await handleEmailSend(req, res);
}
