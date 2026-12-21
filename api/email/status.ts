import type { ApiRequest, ApiResponse } from '../_shared.js';
import { handleEmailStatus } from '../_shared.js';

export default function handler(req: ApiRequest, res: ApiResponse) {
  handleEmailStatus(req, res);
}
