import type { ApiRequest, ApiResponse } from '../_shared.js';
import { handleSheetsFetchCsv } from '../_shared.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  await handleSheetsFetchCsv(req, res);
}
