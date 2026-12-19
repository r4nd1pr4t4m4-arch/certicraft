import { handleMidtransStatus, type ApiRequest, type ApiResponse } from '../_shared.js';

export default function handler(req: ApiRequest, res: ApiResponse) {
  handleMidtransStatus(req, res);
}
