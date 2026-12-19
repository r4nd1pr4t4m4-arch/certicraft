import { handleIpFingerprint, type ApiRequest, type ApiResponse } from '../_shared';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  await handleIpFingerprint(req, res);
}
