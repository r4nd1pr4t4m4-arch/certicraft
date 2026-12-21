import type { ApiRequest, ApiResponse } from '../_shared.js';
import { handleWhatsappEncrypt } from '../_shared.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  await handleWhatsappEncrypt(req, res);
}
