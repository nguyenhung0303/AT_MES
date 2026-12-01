export type GroupBy = 'day' | 'week' | 'month';
export interface Row3 { total: number; pass: number; fail: number }
export interface Stats {
  summary: Row3;
  byProduct: (Row3 & { product: string })[];
  trend: (Row3 & { bucket: string })[];
  byShift: (Row3 & { workDate: string; shift: number })[];
  defects: { defectCode: string; count: number }[];
}

export interface CycleResult {
  Id: number;
  Product: string | null;
  SN: string | null;
  Result: string | null;
  DefectCode: string | null;
  UpdatedAt: string | null;
}

const API = 'http://localhost:3000/api/cycle-results';

export const EMPTY_STATS: Stats = {
  summary: { total: 0, pass: 0, fail: 0 },
  byProduct: [], trend: [], byShift: [], defects: [],
};

export async function fetchProducts(): Promise<string[]> {
  const res = await fetch(`${API}/products`);
  if (!res.ok) throw new Error('Không tải được danh sách sản phẩm');
  return ((await res.json()) as { product: string }[]).map((p) => p.product);
}

export async function fetchStats(from: string, to: string, product: string | undefined, groupBy: GroupBy): Promise<Stats> {
  const qs = new URLSearchParams({ from, to, groupBy });
  if (product) qs.set('product', product);
  const res = await fetch(`${API}/stats?${qs}`);
  if (!res.ok) throw new Error('Không tải được thống kê');
  return res.json();
}

export async function fetchResults(limit = 500): Promise<CycleResult[]> {
  const res = await fetch(`${API}?limit=${limit}`);
  if (!res.ok) throw new Error('Không tải được dữ liệu');
  return res.json();
}
export interface DetailRow {
  Id: number;
  Product: string | null;
  SN: string | null;
  Result: string | null;
  DefectCode: string | null;
  UpdatedAt: string | null;
  Shift: number;
}

export async function fetchDetail(date: string, shift?: number, product?: string, result?: string): Promise<DetailRow[]> {
  const qs = new URLSearchParams({ date });
  if (shift) qs.set('shift', String(shift));
  if (product) qs.set('product', product);
  if (result) qs.set('result', result);
  const res = await fetch(`${API}/detail?${qs}`);
  if (!res.ok) throw new Error('Không tải được chi tiết ngày');
  return res.json();
}