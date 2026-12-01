import dayjs from 'dayjs';

export interface Row3 { total: number; pass: number; fail: number }
export interface Stats {
  summary: Row3;
  byProduct: (Row3 & { product: string })[];
  trend: (Row3 & { bucket: string })[];
  byShift: (Row3 & { workDate: string; shift: number })[];
  defects: { defectCode: string; count: number }[];
}

// số ngẫu nhiên cố định theo seed để mỗi lần tải không đổi
function rnd(seed: number) {
  const x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
}

const PRODUCTS = ['H1', 'H2', 'H3'];
const DEFECTS = ['NGCA01', 'NGCA02', 'NGPO03', 'NGSC04', 'NGMK05'];

export function buildMock(from: string, to: string, product: string | undefined, groupBy: 'day' | 'week' | 'month'): Stats {
  const byShift: Stats['byShift'] = [];
  const byProductMap = new Map<string, Row3>();
  const defectMap = new Map<string, number>();

  const days = dayjs(to).diff(dayjs(from), 'day') + 1;
  for (let d = 0; d < days; d++) {
    const date = dayjs(from).add(d, 'day');
    for (const shift of [1, 2, 3]) {
      for (const [pi, p] of PRODUCTS.entries()) {
        if (product && p !== product) continue;
        const seed = date.valueOf() / 86400000 + shift * 7 + pi * 13;
        const total = Math.round(300 + rnd(seed) * 200);
        const fail = Math.round(total * (0.02 + rnd(seed + 1) * 0.08));
        const pass = total - fail;

        const sh = byShift.find((r) => r.workDate === date.format('YYYY-MM-DD') && r.shift === shift);
        if (sh) { sh.total += total; sh.pass += pass; sh.fail += fail; }
        else byShift.push({ workDate: date.format('YYYY-MM-DD'), shift, total, pass, fail });

        const bp = byProductMap.get(p) ?? { total: 0, pass: 0, fail: 0 };
        bp.total += total; bp.pass += pass; bp.fail += fail;
        byProductMap.set(p, bp);

        for (let i = 0; i < fail; i++) {
          const code = DEFECTS[Math.floor(Math.pow(rnd(seed + i + 3), 2) * DEFECTS.length)];
          defectMap.set(code, (defectMap.get(code) ?? 0) + 1);
        }
      }
    }
  }

  const bucketOf = (date: string) => {
    const dt = dayjs(date);
    if (groupBy === 'month') return dt.startOf('month').format('YYYY-MM-DD');
    if (groupBy === 'week') return dt.subtract((dt.day() + 6) % 7, 'day').format('YYYY-MM-DD');
    return date;
  };
  const trendMap = new Map<string, Row3>();
  byShift.forEach((r) => {
    const b = bucketOf(r.workDate);
    const t = trendMap.get(b) ?? { total: 0, pass: 0, fail: 0 };
    t.total += r.total; t.pass += r.pass; t.fail += r.fail;
    trendMap.set(b, t);
  });

  const sum = (rows: Row3[]) =>
    rows.reduce((a, r) => ({ total: a.total + r.total, pass: a.pass + r.pass, fail: a.fail + r.fail }), { total: 0, pass: 0, fail: 0 });

  return {
    summary: sum(byShift),
    byProduct: [...byProductMap.entries()].map(([product, v]) => ({ product, ...v })),
    trend: [...trendMap.entries()].sort().map(([bucket, v]) => ({ bucket, ...v })),
    byShift,
    defects: [...defectMap.entries()].map(([defectCode, count]) => ({ defectCode, count })).sort((a, b) => b.count - a.count),
  };
}