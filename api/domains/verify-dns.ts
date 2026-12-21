import type { ApiRequest, ApiResponse } from '../_shared.js';
import { handleDomainVerifyDns } from '../_shared.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  await handleDomainVerifyDns(req, res);
}
