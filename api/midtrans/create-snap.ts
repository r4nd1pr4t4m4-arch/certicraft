import { handleMidtransCreateSnap, type ApiRequest, type ApiResponse } from '../_shared.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  await handleMidtransCreateSnap(req, res);
}
