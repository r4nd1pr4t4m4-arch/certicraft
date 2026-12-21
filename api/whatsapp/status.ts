import type { ApiRequest, ApiResponse } from '../_shared.js';
import { handleWhatsappStatus } from '../_shared.js';

export default function handler(req: ApiRequest, res: ApiResponse) {
  handleWhatsappStatus(req, res);
}
