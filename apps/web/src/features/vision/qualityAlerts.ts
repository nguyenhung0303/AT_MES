import dayjs from 'dayjs';
import type { Stats } from './ccdApi';

const storageKey = 'ccd.quality-alerts.v1';

export function productionDay(now = dayjs()) {
  return now.subtract(450, 'minute').format('YYYY-MM-DD');
}

export function nextShiftDelay(now = dayjs()) {
  const start = now.startOf('day').hour(7).minute(30);
  return (now.isBefore(start) ? start : start.add(1, 'day')).diff(now);
}

type Alert = { key: string; product: string; pass: number; total: number; yieldRate: number };

export function readAlerts(date: string): Alert[] {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (saved?.date === date && Array.isArray(saved.items)) {
      return saved.items.filter((item: Alert) => typeof item?.product === 'string' &&
        Number.isFinite(item.yieldRate) && item.key === date + ':' + item.product);
    }
  } catch { /* Storage can be unavailable or contain invalid data. */ }
  return [];
}

export function collectAlerts(date: string, rows: Stats['byProduct'], previous: Alert[] = []): Alert[] {
  // Ignore a delayed response from yesterday, even if it arrives after the new day's first poll.
  if (date !== productionDay()) return [];
  const entries = new Map([...previous, ...readAlerts(date)].map(item => [item.product, item]));
  for (const { product, pass, total } of rows) {
    if (!total || pass / total >= 0.85) continue;
    entries.set(product, { key: date + ':' + product, product, pass, total, yieldRate: pass / total * 100 });
  }
  const items = Array.from(entries.values());
  try {
    localStorage.setItem(storageKey, JSON.stringify({ date, items }));
  } catch { /* React Query keeps the current session's copy. */ }
  return items;
}
