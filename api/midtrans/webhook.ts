import { handleMidtransWebhook, type ApiRequest, type ApiResponse } from '../_shared.js';

export default function handler(req: ApiRequest, res: ApiResponse) {
  handleMidtransWebhook(req, res);
}
