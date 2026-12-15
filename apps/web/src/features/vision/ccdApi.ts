import { API_BASE } from '../../config';
import { apiFetch } from '../../auth';

export type GroupBy = 'day' | 'week' | 'month';
export interface Row3 { total: number; pass: number; fail: number }
export interface Stats {
  summary: Row3;
  byProduct: (Row3 & { product: string })[];
  trend: (Row3 & { bucket: string })[];
  byShift: (Row3 & { workDate: string; shift: number })[];
  defects: { defectCode: string; count: number }[];
}

export interface ProductModelMapping {
  id: string;
  matchText: string;
  productName: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProductStationMapping {
  id: string;
  matchText: string;
  stationName: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProductModelOverride {
  id: string;
  model: string;
  productName: string | null;
  stationName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CycleResult {
  Id: number;
  Product: string | null;
  SN: string | null;
  Result: string | null;
  DefectCode: string | null;
  UpdatedAt: string | null;
}

const API = `${API_BASE}/cycle-results`;

export async function fetchProductMappings(): Promise<ProductModelMapping[]> {
  const res = await apiFetch(`${API}/product-mappings`);
  if (!res.ok) throw new Error('Không tải được quy tắc Model/Product');
  return res.json();
}

export async function fetchStationMappings(): Promise<ProductStationMapping[]> {
  const res = await apiFetch(`${API}/station-mappings`);
  if (!res.ok) throw new Error('Không tải được quy tắc Status Station');
  return res.json();
}

export async function fetchModelOverrides(): Promise<ProductModelOverride[]> {
  const res = await apiFetch(`${API}/model-overrides`);
  if (!res.ok) throw new Error('Không tải được quy tắc nhập thủ công Model');
  return res.json();
}

export const EMPTY_STATS: Stats = {
  summary: { total: 0, pass: 0, fail: 0 },
  byProduct: [], trend: [], byShift: [], defects: [],
};

export async function fetchProducts(): Promise<string[]> {
  const res = await apiFetch(`${API}/products`);
  if (!res.ok) throw new Error('Không tải được danh sách sản phẩm');
  return ((await res.json()) as { product: string }[]).map((p) => p.product);
}

export async function fetchStats(
  from: string,
  to: string,
  product: string | undefined,
  groupBy: GroupBy,
): Promise<Stats> {
  const qs = new URLSearchParams({ from, to, groupBy });
  if (product) qs.set('product', product);
  const res = await apiFetch(`${API}/stats?${qs}`);
  if (!res.ok) throw new Error('Không tải được thống kê');
  return res.json();
}

export async function fetchResults(limit = 500): Promise<CycleResult[]> {
  const res = await apiFetch(`${API}?limit=${limit}`);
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
  const res = await apiFetch(`${API}/detail?${qs}`);
  if (!res.ok) throw new Error('Không tải được chi tiết ngày');
  return res.json();
}
export interface SearchParams {
  keyword?: string; product?: string; result?: string; defectCode?: string;
  from?: string; to?: string; page: number; pageSize: number;
}
export interface SearchRow extends CycleResult { SN1: string | null; SN2: string | null; SN3: string | null }

export async function fetchSearch(p: SearchParams): Promise<{ total: number; items: SearchRow[] }> {
  const qs = new URLSearchParams();
  Object.entries(p).forEach(([k, v]) => {
    if (v !== undefined && v !== '') qs.set(k, String(v));
  });
  const res = await apiFetch(`${API}/search?${qs}`);
  if (!res.ok) throw new Error('Không tìm kiếm được');
  return res.json();
}
export async function fetchLastUpdated(): Promise<Record<string, string>> {
  const res = await apiFetch(`${API}/last-updated`);
  if (!res.ok) throw new Error('Không tải được trạng thái');
  const rows = (await res.json()) as { product: string; lastUpdated: string | null }[];
  return Object.fromEntries(rows.filter((r) => r.lastUpdated).map((r) => [r.product, r.lastUpdated as string]));
}
