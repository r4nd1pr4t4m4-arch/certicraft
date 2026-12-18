import type { CounterConfig } from '@/src/types/template';

export function formatCounter(config: CounterConfig, offset = 0): string {
  const num = Math.max(0, (config.currentNumber ?? 1) + offset);
  const digits = Math.max(1, Math.min(10, config.digits ?? 3));
  const padded = String(num).padStart(digits, '0');
  return `${config.prefix ?? ''}${padded}${config.suffix ?? ''}`;
}
