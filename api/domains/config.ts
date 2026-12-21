import type { ApiRequest, ApiResponse } from '../_shared.js';
import { handleDomainConfig } from '../_shared.js';

export default function handler(req: ApiRequest, res: ApiResponse) {
  handleDomainConfig(req, res);
}
