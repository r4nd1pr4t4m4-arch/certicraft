import type { ApiRequest, ApiResponse } from '../_shared.js';
import { handleEmailEncrypt } from '../_shared.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  await handleEmailEncrypt(req, res);
}
