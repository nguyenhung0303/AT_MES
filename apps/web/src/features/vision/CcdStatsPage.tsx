import { useQueries, useQuery } from '@tanstack/react-query';
import { Badge, Button, Card, Col, DatePicker, Empty, Input, Pagination, Row, Segmented, Space, Statistic, Table, Tag, Tooltip as AntTooltip, Typography } from 'antd';
import { ArrowLeftOutlined, SearchOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import { useCallback, useEffect, useMemo, useRef, useState, type ThHTMLAttributes } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { useI18n } from '../../i18n/useI18n';
import {
  EMPTY_STATS,
  fetchLastUpdated,
  fetchModelOverrides,
  fetchProductMappings,
  fetchStationMappings,
  fetchStats,
  type GroupBy,
  type ProductModelOverride,
  type ProductModelMapping,
  type ProductStationMapping,
  type Row3,
} from './ccdApi';
import DayDetailDrawer from './DayDetailDrawer';
import './CcdStatsPage.css';
import * as XLSX from 'xlsx-js-style';
import { DownloadOutlined } from '@ant-design/icons';
import { message } from 'antd';

const pct = (p: number, t: number) => (t ? (p / t) * 100 : 0);
const GREEN = '#52c41a';
const RED = '#f5222d';
const yieldColor = (y: number) => (y >= 90 ? 'green' : y >= 80 ? 'orange' : 'red');
const RUNNING_MINUTES = 60; // có dữ liệu trong 60 phút gần nhất = Running
const MAX_GRID_DAYS = 31;
const LIST_STATE_KEY = 'ccd.stats.list-state';
const COLUMN_WIDTHS_KEY = 'ccd.stats.column-widths';
const MIN_COLUMN_WIDTH = 60;
const MAX_COLUMN_WIDTH = 1200;
const DEFAULT_COLUMN_WIDTHS: Record<string, number> = {
  product: 160,
  model: 220,
  station: 150,
  total: 90,
  pass: 80,
  fail: 80,
  yield: 100,
  status: 110,
  lastUpdate: 180,
  actions: 100,
};
type StatsView = 'list' | 'grid';
type RangeMode = 'last7' | 'fixed';

interface ResizeHeaderCellProps extends ThHTMLAttributes<HTMLTableCellElement> {
  resizeId?: string;
  onResizeStart?: (id: string, clientX: number) => void;
}

function ResizeHeaderCell({
  resizeId,
  onResizeStart,
  className,
  style,
  children,
  ...props
}: ResizeHeaderCellProps) {
  const isFixedColumn = className?.includes('ant-table-cell-fix-') ?? false;
  return (
    <th
      {...props}
      className={['ccd-resizable-header', className].filter(Boolean).join(' ')}
      style={isFixedColumn ? style : { ...style, position: style?.position ?? 'relative' }}
    >
      {children}
      {resizeId && (
        <span
          aria-hidden="true"
          className="ccd-column-resize-handle"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            event.stopPropagation();
            onResizeStart?.(resizeId, event.clientX);
          }}
        />
      )}
    </th>
  );
}

function restoreColumnWidths(): Record<string, number> {
  try {
    const stored = localStorage.getItem(COLUMN_WIDTHS_KEY);
    if (!stored) return {};
    const parsed = JSON.parse(stored) as Record<string, unknown>;
    return Object.fromEntries(
      Object.entries(parsed).filter(
        (entry): entry is [string, number] =>
          typeof entry[1] === 'number' &&
          Number.isFinite(entry[1]) &&
          entry[1] >= MIN_COLUMN_WIDTH &&
          entry[1] <= MAX_COLUMN_WIDTH,
      ),
    );
  } catch (error) {
    console.error('Could not restore CCD table column widths.', error);
    return {};
  }
}

interface StatsListState {
  range: [Dayjs, Dayjs];
  keyword: string;
  view: StatsView;
  page: number;
  rangeMode: RangeMode;
}

function restoreListState(): StatsListState {
  const defaults: StatsListState = {
    range: [dayjs().subtract(29, 'day'), dayjs()],
    keyword: '',
    view: 'list',
    page: 1,
    rangeMode: 'fixed',
  };
  try {
    const stored = sessionStorage.getItem(LIST_STATE_KEY);
    if (!stored) return defaults;

    const saved = JSON.parse(stored) as {
      from?: unknown;
      to?: unknown;
      keyword?: unknown;
      view?: unknown;
      page?: unknown;
      rangeMode?: unknown;
    };
    const from = typeof saved.from === 'string' ? dayjs(saved.from) : defaults.range[0];
    const to = typeof saved.to === 'string' ? dayjs(saved.to) : defaults.range[1];
    const savedView = saved.view === 'grid' ? 'grid' : 'list';
    const isLegacyLast7 =
      saved.rangeMode === undefined &&
      savedView === 'grid' &&
      from.isValid() &&
      to.isValid() &&
      to.startOf('day').diff(from.startOf('day'), 'day') === 6;
    const rangeMode: RangeMode =
      saved.rangeMode === 'last7' || isLegacyLast7 ? 'last7' : 'fixed';
    const range: [Dayjs, Dayjs] =
      rangeMode === 'last7'
        ? [dayjs().subtract(6, 'day'), dayjs()]
        : from.isValid() && to.isValid() && !from.isAfter(to, 'day')
          ? [from, to]
          : defaults.range;

    return {
      range,
      keyword: typeof saved.keyword === 'string' ? saved.keyword : defaults.keyword,
      view: savedView,
      page: typeof saved.page === 'number' && Number.isInteger(saved.page) && saved.page > 0 ? saved.page : 1,
      rangeMode,
    };
  } catch (error) {
    console.error('Could not restore CCD statistics list state.', error);
    return defaults;
  }
}

const isRunning = (product: string, lastMap: Record<string, string>) => {
  const last = lastMap[product];
  return !!last && dayjs().diff(dayjs(last), 'minute') < RUNNING_MINUTES;
};
const stationStatus = (
  product: string,
  mappings: ProductStationMapping[],
  overrides: ProductModelOverride[],
) => {
  const manual = overrides.find((item) => item.model.toLowerCase() === product.toLowerCase())?.stationName;
  if (manual) return manual;

  const model = product.toLowerCase();
  const mapping = mappings.find((item) => model.includes(item.matchText.toLowerCase()));
  if (mapping) return mapping.stationName;

  const suffix = product.match(/(ATL|CCD|VI)(\d*)$/i);
  if (!suffix) return '-';
  const station = suffix[1].toUpperCase();
  return station === 'ATL' ? `AutoLink${suffix[2]}` : `${station}${suffix[2]}`;
};
const displayProduct = (model: string, mappings: ProductModelMapping[], overrides: ProductModelOverride[]) => {
  const manual = overrides.find((item) => item.model.toLowerCase() === model.toLowerCase())?.productName;
  if (manual) return manual;

  const match = mappings.find((mapping) => model.toLowerCase().includes(mapping.matchText.toLowerCase()));
  return match?.productName ?? model;
};
const groupRowSpan = <T,>(rows: T[], index: number, getValue: (row: T) => string) => {
  if (index > 0 && getValue(rows[index]) === getValue(rows[index - 1])) return 0;
  let span = 1;
  while (index + span < rows.length && getValue(rows[index + span]) === getValue(rows[index])) span++;
  return span;
};

export default function CcdStatsPage() {
  const { t } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();
  const product = searchParams.get('product') || undefined;
  const [savedListState] = useState(restoreListState);
  const [range, setRange] = useState<[Dayjs, Dayjs]>(savedListState.range);
  const [groupBy, setGroupBy] = useState<GroupBy>('day');
  const [detail, setDetail] = useState<{ date: string; shift?: number } | null>(null);
  const [keyword, setKeyword] = useState(savedListState.keyword);
  const [view, setView] = useState<StatsView>(savedListState.view);
  const [tablePage, setTablePage] = useState(savedListState.page);
  const [rangeMode, setRangeMode] = useState<RangeMode>(savedListState.rangeMode);
  const [columnWidths, setColumnWidths] = useState<Record<string, number>>(restoreColumnWidths);
  const resizeCleanup = useRef<(() => void) | null>(null);

  const startColumnResize = useCallback(
    (id: string, startX: number) => {
      resizeCleanup.current?.();
      const startWidth = columnWidths[id] ?? DEFAULT_COLUMN_WIDTHS[id] ?? 100;
      const onMove = (event: PointerEvent) => {
        const width = Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, startWidth + event.clientX - startX));
        setColumnWidths((current) => ({ ...current, [id]: width }));
      };
      const onStop = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onStop);
        window.removeEventListener('pointercancel', onStop);
        document.body.classList.remove('ccd-resizing-columns');
        resizeCleanup.current = null;
      };

      document.body.classList.add('ccd-resizing-columns');
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onStop);
      window.addEventListener('pointercancel', onStop);
      resizeCleanup.current = onStop;
    },
    [columnWidths],
  );

  useEffect(() => () => resizeCleanup.current?.(), []);

  useEffect(() => {
    try {
      localStorage.setItem(COLUMN_WIDTHS_KEY, JSON.stringify(columnWidths));
    } catch (error) {
      console.error('Could not save CCD table column widths.', error);
    }
  }, [columnWidths]);

  const headerResizeProps = (id: string): ResizeHeaderCellProps => ({
    resizeId: id,
    onResizeStart: startColumnResize,
  });
  const resizeColumn = (id: string, defaultWidth?: number) => ({
    width: columnWidths[id] ?? defaultWidth ?? DEFAULT_COLUMN_WIDTHS[id] ?? 100,
    onHeaderCell: () => headerResizeProps(id),
  });

  useEffect(() => {
    try {
      sessionStorage.setItem(
        LIST_STATE_KEY,
        JSON.stringify({
          from: range[0].format('YYYY-MM-DD'),
          to: range[1].format('YYYY-MM-DD'),
          keyword,
          view,
          page: tablePage,
          rangeMode,
        }),
      );
    } catch (error) {
      console.error('Could not save CCD statistics list state.', error);
    }
  }, [range, keyword, view, tablePage, rangeMode]);

  useEffect(() => {
    if (!product) setDetail(null);
  }, [product]);

  const openProduct = (selectedProduct: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('product', selectedProduct);
    setSearchParams(next);
  };

  const returnToList = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('product');
    setSearchParams(next, { replace: true });
  };

  const from = range[0].format('YYYY-MM-DD');
  const to = range[1].format('YYYY-MM-DD');

  const { data: overall, isLoading: loadingAll, error: errAll } = useQuery({
    queryKey: ['ccd-stats', from, to, undefined, 'day'],
    queryFn: () => fetchStats(from, to, undefined, 'day'),
    refetchInterval: 10000,
  });

  const { data: lastMap = {} } = useQuery({
    queryKey: ['ccd-last-updated'],
    queryFn: fetchLastUpdated,
    refetchInterval: 30000,
  });
  const {
    data: productMappings = [],
    isFetching: loadingProductMappings,
    error: productMappingsError,
  } = useQuery({
    queryKey: ['ccd-product-mappings'],
    queryFn: fetchProductMappings,
  });
  const orderedProductMappings = useMemo(
    () => [...productMappings].sort((a, b) => b.matchText.length - a.matchText.length),
    [productMappings],
  );
  const {
    data: stationMappings = [],
    isFetching: loadingStationMappings,
    error: stationMappingsError,
  } = useQuery({
    queryKey: ['ccd-station-mappings'],
    queryFn: fetchStationMappings,
  });
  const orderedStationMappings = useMemo(
    () => [...stationMappings].sort((a, b) => b.matchText.length - a.matchText.length),
    [stationMappings],
  );
  const {
    data: modelOverrides = [],
    isFetching: loadingModelOverrides,
    error: modelOverridesError,
  } = useQuery({
    queryKey: ['ccd-model-overrides'],
    queryFn: fetchModelOverrides,
  });
  const orderedModelOverrides = useMemo(
    () => [...modelOverrides].sort((a, b) => b.model.length - a.model.length),
    [modelOverrides],
  );

  const productRows = overall?.byProduct;
  // Keep models with the same displayed Product and Station together.
  const sortedProducts = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return (productRows ?? [])
      .filter((r) => r.product.toLowerCase().includes(kw))
      .map((row, index) => ({ row, index }))
      .sort(
        (a, b) => {
          const productOrder = displayProduct(a.row.product, orderedProductMappings, orderedModelOverrides).localeCompare(
            displayProduct(b.row.product, orderedProductMappings, orderedModelOverrides),
            undefined,
            { sensitivity: 'base' },
          );
          if (productOrder) return productOrder;

          const stationOrder = stationStatus(a.row.product, orderedStationMappings, orderedModelOverrides).localeCompare(
            stationStatus(b.row.product, orderedStationMappings, orderedModelOverrides),
            undefined,
            { sensitivity: 'base' },
          );
          if (stationOrder) return stationOrder;

          return (
            Number(isRunning(b.row.product, lastMap)) - Number(isRunning(a.row.product, lastMap)) ||
            a.index - b.index
          );
        },
      )
      .map(({ row }) => row);
  }, [productRows, lastMap, keyword, orderedProductMappings, orderedStationMappings, orderedModelOverrides]);
  const pageSize = 20;
  const pageCount = Math.max(1, Math.ceil(sortedProducts.length / pageSize));
  const currentPage = Math.min(tablePage, pageCount);
  const pageProducts = useMemo(
    () => sortedProducts.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [sortedProducts, currentPage],
  );

  // các ngày trong khoảng đã chọn (cũ -> mới), tối đa 31 ngày
  const gridDays = useMemo(() => {
    const end = range[1].startOf('day');
    const total = Math.min(end.diff(range[0].startOf('day'), 'day') + 1, MAX_GRID_DAYS);
    return Array.from({ length: Math.max(total, 1) }, (_, i) => end.subtract(total - 1 - i, 'day').format('YYYY-MM-DD'));
  }, [range]);

  const gridQueries = useQueries({
    queries: sortedProducts.map((r) => ({
      queryKey: ['ccd-grid', r.product, gridDays[0], gridDays[gridDays.length - 1]],
      queryFn: () => fetchStats(gridDays[0], gridDays[gridDays.length - 1], r.product, 'day'),
      enabled: view === 'grid' && !product && gridDays.length > 0,
      refetchInterval: 30000,
    })),
  });

  // product -> (ngày -> {total,pass,fail})
  const gridData = useMemo(() => {
    const m = new Map<string, Map<string, Row3>>();
    sortedProducts.forEach((r, i) => {
      const days = new Map<string, Row3>();
      (gridQueries[i]?.data?.byShift ?? []).forEach((x) => {
        const cur = days.get(x.workDate) ?? { total: 0, pass: 0, fail: 0 };
        days.set(x.workDate, {
          total: cur.total + x.total,
          pass: cur.pass + x.pass,
          fail: cur.fail + x.fail,
        });
      });
      m.set(r.product, days);
    });
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortedProducts, gridQueries.map((q) => q.dataUpdatedAt).join(',')]);

  const { data: fetched, isLoading, error } = useQuery({
    queryKey: ['ccd-stats', from, to, product, groupBy],
    queryFn: () => fetchStats(from, to, product, groupBy),
    enabled: !!product,
    refetchInterval: 10000,
  });
  const data = fetched ?? EMPTY_STATS;

  const trend = useMemo(
    () => data.trend.map((r) => ({ ...r, yield: +pct(r.pass, r.total).toFixed(2) })),
    [data],
  );

  const shiftSummary = useMemo(
    () =>
      [1, 2].map((s) => {
        const rows = data.byShift.filter((r) => r.shift === s);
        const total = rows.reduce((a, r) => a + r.total, 0);
        const pass = rows.reduce((a, r) => a + r.pass, 0);
        return { name: t('stats.shift', { n: s }), pass, fail: total - pass, yield: +pct(pass, total).toFixed(2) };
      }),
    [data, t],
  );

  const dayShift = useMemo(() => {
    const map = new Map<string, Record<number, Row3>>();
    data.byShift.forEach((r) => {
      const m = map.get(r.workDate) ?? {};
      m[r.shift] = r;
      map.set(r.workDate, m);
    });
    return [...map.entries()].map(([date, s]) => ({ date, s })).reverse();
  }, [data]);

  const pareto = useMemo(() => {
    const sum = data.defects.reduce((a, d) => a + d.count, 0);
    let acc = 0;
    return data.defects.map((d) => {
      acc += d.count;
      return { ...d, cumulative: +pct(acc, sum).toFixed(1) };
    });
  }, [data]);

  const s = data.summary;
  const shiftCell = (date: string, shift: number, r?: Row3) =>
    r ? (
      <a onClick={() => setDetail({ date, shift })}>
        {r.pass}/{r.total} <Tag color={yieldColor(pct(r.pass, r.total))}>{pct(r.pass, r.total).toFixed(1)}%</Tag>
      </a>
    ) : '-';
  const exportExcel = () => {
    if (!sortedProducts.length) return message.warning(t('stats.exportEmpty'));

    let rows: Record<string, string | number>[];
    let sheet: string;

    if (view === 'grid') {
      sheet = 'Bang theo ngay';
      rows = sortedProducts.flatMap((r) => {
        const rates: Record<string, string> = {
          [t('stats.product')]: displayProduct(r.product, orderedProductMappings, orderedModelOverrides),
          [t('stats.model')]: r.product,
          [t('stats.stationStatus')]: stationStatus(r.product, orderedStationMappings, orderedModelOverrides),
        };
        const counts: Record<string, string> = {};
        gridDays.forEach((d) => {
          const c = gridData.get(r.product)?.get(d);
          const key = dayjs(d).format('DD/MM/YYYY');
          rates[key] = c?.total ? `${pct(c.pass, c.total).toFixed(2)}%` : '';
          counts[key] = c?.total ? `${c.pass}/${c.total}` : '';
        });
        return [rates, counts];
      });
    } else {
      sheet = 'Danh sach';
      rows = sortedProducts.map((r) => ({
        [t('stats.product')]: displayProduct(r.product, orderedProductMappings, orderedModelOverrides),
        [t('stats.model')]: r.product,
        [t('stats.stationStatus')]: stationStatus(r.product, orderedStationMappings, orderedModelOverrides),
        [t('stats.total')]: r.total,
        PASS: r.pass,
        FAIL: r.fail,
        'Yield %': +pct(r.pass, r.total).toFixed(2),
        [t('stats.status')]: isRunning(r.product, lastMap) ? t('stats.running') : t('stats.stop'),
        [t('stats.lastUpdate')]: lastMap[r.product]
          ? dayjs(lastMap[r.product]).format('DD/MM/YYYY HH:mm:ss')
          : '',
      }));
    }

    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = Object.keys(rows[0]).map((k) => ({ wch: Math.max(12, k.length + 2) }));
    // Grid exports use two Excel rows per model so the percentage can have its own bottom border.
    const rowsPerModel = view === 'grid' ? 2 : 1;
    const merges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = [];
    const mergeRepeatedColumn = (column: number, getValue: (row: (typeof sortedProducts)[number]) => string) => {
      let start = 0;
      while (start < sortedProducts.length) {
        let end = start + 1;
        const value = getValue(sortedProducts[start]);
        while (end < sortedProducts.length && getValue(sortedProducts[end]) === value) end++;
        const firstRow = start * rowsPerModel + 1;
        const lastRow = end * rowsPerModel;
        if (lastRow > firstRow) {
          merges.push({ s: { r: firstRow, c: column }, e: { r: lastRow, c: column } });
        }
        start = end;
      }
    };
    mergeRepeatedColumn(0, (row) =>
      displayProduct(row.product, orderedProductMappings, orderedModelOverrides),
    );
    mergeRepeatedColumn(2, (row) =>
      stationStatus(row.product, orderedStationMappings, orderedModelOverrides),
    );
    if (view === 'grid') {
      mergeRepeatedColumn(1, (row) => row.product);
    } else {
      mergeRepeatedColumn(7, (row) => (isRunning(row.product, lastMap) ? t('stats.running') : t('stats.stop')));
    }
    ws['!merges'] = merges;
    if (view === 'grid') {
      const dayColumns = Object.keys(rows[0]).length - 1;
      const firstDayColumn = dayColumns + 1 - gridDays.length;
      const divider = { bottom: { style: 'thin', color: { rgb: '94A3B8' } } };
      for (let col = 0; col <= dayColumns; col++) {
        for (let row = 0; row <= rows.length; row++) {
          const cell = ws[XLSX.utils.encode_cell({ r: row, c: col })];
          if (cell) {
            cell.s = {
              alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
              ...(col >= firstDayColumn && row % 2 === 1 ? { border: divider } : {}),
            };
          }
        }
      }
      ws['!rows'] = [{ hpt: 20 }, ...rows.map(() => ({ hpt: 18 }))];
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheet);
    const days = view === 'grid' ? `${gridDays[0]}_${gridDays[gridDays.length - 1]}` : `${from}_${to}`;
    XLSX.writeFile(wb, `CCD_${view === 'grid' ? 'bang' : 'danh-sach'}_${days}.xlsx`);
  };

   const rangePicker = (
    <Space size={8}>
      <DatePicker
        value={range[0]}
        allowClear={false}
        format="DD/MM/YYYY"
        placeholder={t('stats.fromDate')}
        disabledDate={(d) => d.isAfter(range[1], 'day')}
        onChange={(d) => {
          if (!d) return;
          setRange([d, range[1]]);
          setRangeMode('fixed');
          setTablePage(1);
        }}
      />
      <span>→</span>
      <DatePicker
        value={range[1]}
        allowClear={false}
        format="DD/MM/YYYY"
        placeholder={t('stats.toDate')}
        disabledDate={(d) => d.isBefore(range[0], 'day')}
        onChange={(d) => {
          if (!d) return;
          setRange([range[0], d]);
          setRangeMode('fixed');
          setTablePage(1);
        }}
      />
    </Space>
  );

  /* ============ Màn 1: chọn sản phẩm ============ */
  if (!product) {
    return (
      <div>
        <Typography.Title level={3}>{t('stats.title')}</Typography.Title>
        {errAll && <Typography.Text type="danger">{(errAll as Error).message}</Typography.Text>}

        <Card size="small" style={{ margin: '12px 0 16px' }}>
          <Space wrap>
            {rangePicker}
            <Input
              allowClear
              style={{ width: 280 }}
              prefix={<SearchOutlined />}
              placeholder={t('stats.searchPh')}
              value={keyword}
              onChange={(e) => {
                setKeyword(e.target.value);
                setTablePage(1);
              }}
            />
            
            <Segmented
              value={view}
              onChange={(v) => {
                const next = v as 'list' | 'grid';
                setView(next);
                setTablePage(1);
                if (next === 'grid') {
                  setRange([dayjs().subtract(6, 'day'), dayjs()]);
                  setRangeMode('last7');
                }
              }}
              options={[
                { label: t('stats.viewList'), value: 'list' },
                { label: t('stats.viewGrid'), value: 'grid' },
              ]}
              
            />
            <Button
              type="primary"
              icon={<DownloadOutlined />}
              onClick={exportExcel}
              disabled={
                loadingProductMappings ||
                loadingStationMappings ||
                loadingModelOverrides ||
                !!productMappingsError ||
                !!stationMappingsError ||
                !!modelOverridesError
              }
            >
              {t('stats.export')}
            </Button>
          </Space>
        </Card>
        {productMappingsError && (
          <Typography.Text type="danger" style={{ display: 'block', marginBottom: 12 }}>
            {(productMappingsError as Error).message}
          </Typography.Text>
        )}
        {stationMappingsError && (
          <Typography.Text type="danger" style={{ display: 'block', marginBottom: 12 }}>
            {(stationMappingsError as Error).message}
          </Typography.Text>
        )}
        {modelOverridesError && (
          <Typography.Text type="danger" style={{ display: 'block', marginBottom: 12 }}>
            {(modelOverridesError as Error).message}
          </Typography.Text>
        )}

        {view === 'list' ? (
          <Card title={t('stats.choose')}>
            <Table
              rowKey="product"
              className="ccd-resizable-table"
              components={{ header: { cell: ResizeHeaderCell } }}
              tableLayout="fixed"
              loading={loadingAll}
              pagination={false}
              dataSource={pageProducts}
              scroll={{ x: 'max-content' }}
              locale={{ emptyText: <Empty description={t('stats.noData')} /> }}
              onRow={(r) => ({ onClick: () => openProduct(r.product), style: { cursor: 'pointer' } })}
              columns={[
                {
                  ...resizeColumn('product'),
                  title: t('stats.product'),
                  render: (_: unknown, r: { product: string }) =>
                    displayProduct(r.product, orderedProductMappings, orderedModelOverrides),
                  onCell: (_record, index) => ({
                    rowSpan: groupRowSpan(
                      pageProducts,
                      index ?? 0,
                      (item) => displayProduct(item.product, orderedProductMappings, orderedModelOverrides),
                    ),
                  }),
                },
                {
                  ...resizeColumn('model'),
                  title: t('stats.model'),
                  dataIndex: 'product',
                  render: (v: string) => <a>{v}</a>,
                },
                {
                  ...resizeColumn('station'),
                  title: t('stats.stationStatus'),
                  render: (_: unknown, r: Row3 & { product: string }) =>
                    stationStatus(r.product, orderedStationMappings, orderedModelOverrides),
                  onCell: (_record, index) => ({
                    rowSpan: groupRowSpan(
                      pageProducts,
                      index ?? 0,
                      (item) => stationStatus(item.product, orderedStationMappings, orderedModelOverrides),
                    ),
                  }),
                },
                { ...resizeColumn('total'), title: t('stats.total'), dataIndex: 'total' },
                { ...resizeColumn('pass'), title: 'PASS', dataIndex: 'pass' },
                { ...resizeColumn('fail'), title: 'FAIL', dataIndex: 'fail' },
                {
                  ...resizeColumn('yield'),
                  title: 'Yield',
                  render: (_, r) => {
                    const y = pct(r.pass, r.total);
                    return <Tag color={yieldColor(y)}>{y.toFixed(2)}%</Tag>;
                  },
                },
                {
                  ...resizeColumn('status'),
                  title: t('stats.status'),
                  render: (_, r) => {
                    const running = isRunning(r.product, lastMap);
                    return (
                      <Badge
                        status={running ? 'success' : 'error'}
                        text={running ? t('stats.running') : t('stats.stop')}
                      />
                    );
                  },
                  onCell: (_record, index) => ({
                    rowSpan: groupRowSpan(
                      pageProducts,
                      index ?? 0,
                      (item) => (isRunning(item.product, lastMap) ? t('stats.running') : t('stats.stop')),
                    ),
                  }),
                },
                {
                  ...resizeColumn('lastUpdate'),
                  title: t('stats.lastUpdate'),
                  render: (_, r) =>
                    lastMap[r.product] ? dayjs(lastMap[r.product]).format('DD/MM/YYYY HH:mm:ss') : '-',
                },
                {
                  ...resizeColumn('actions'),
                  title: '',
                  render: () => <Button type="link" size="small">{t('stats.viewDetail')}</Button>,
                },
              ]}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
              <Pagination
                current={currentPage}
                pageSize={pageSize}
                total={sortedProducts.length}
                showSizeChanger={false}
                onChange={setTablePage}
              />
            </div>
          </Card>
        ) : (
          <Card title={t('stats.choose')}>
            {range[1].startOf('day').diff(range[0].startOf('day'), 'day') + 1 > MAX_GRID_DAYS && (
              <Typography.Text type="warning" style={{ display: 'block', marginBottom: 8 }}>
                {t('stats.gridLimit')}
              </Typography.Text>
            )}
            <Table
              rowKey="product"
              className="ccd-resizable-table"
              components={{ header: { cell: ResizeHeaderCell } }}
              tableLayout="fixed"
              size="small"
              loading={loadingAll}
              pagination={false}
              dataSource={pageProducts}
              scroll={{ x: 'max-content' }}
              locale={{ emptyText: <Empty description={t('stats.noData')} /> }}
              columns={[
                {
                  ...resizeColumn('product'),
                  title: t('stats.product'),
                  fixed: 'left',
                  render: (_: unknown, r: { product: string }) =>
                    displayProduct(r.product, orderedProductMappings, orderedModelOverrides),
                  onCell: (_record, index) => ({
                    rowSpan: groupRowSpan(
                      pageProducts,
                      index ?? 0,
                      (item) => displayProduct(item.product, orderedProductMappings, orderedModelOverrides),
                    ),
                  }),
                },
                {
                  ...resizeColumn('model'),
                  title: t('stats.model'),
                  dataIndex: 'product',
                  fixed: 'left',
                  render: (v: string) => (
                    <a onClick={() => openProduct(v)}>
                      <Badge status={isRunning(v, lastMap) ? 'success' : 'error'} /> {v}
                    </a>
                  ),
                },
                {
                  ...resizeColumn('station'),
                  title: t('stats.stationStatus'),
                  render: (_: unknown, r: { product: string }) =>
                    stationStatus(r.product, orderedStationMappings, orderedModelOverrides),
                  onCell: (_record, index) => ({
                    rowSpan: groupRowSpan(
                      pageProducts,
                      index ?? 0,
                      (item) => stationStatus(item.product, orderedStationMappings, orderedModelOverrides),
                    ),
                  }),
                },
                ...gridDays.map((d, dayIndex) => ({
                  ...resizeColumn(`day-${dayIndex}`, 100),
                  title: dayjs(d).format('DD/MM'),
                  align: 'center' as const,
                  render: (_: unknown, r: { product: string }) => {
                    const c = gridData.get(r.product)?.get(d);
                    if (!c || !c.total) return <span style={{ color: '#bfbfbf' }}>-</span>;
                    const y = pct(c.pass, c.total);
                    return (
                      <AntTooltip
                        title={
                          <div>
                            <div>
                              <span style={{ color: GREEN }}>{t('stats.pass')}: {c.pass}</span>
                            </div>
                            <div>
                              <span style={{ color: RED }}>{t('stats.fail')}: {c.fail}</span>
                            </div>
                            <div>{t('stats.total')}: {c.total}</div>
                            <div>{t('stats.rate')}: {y.toFixed(2)}%</div>
                          </div>
                        }
                      >
                        <a
                          onClick={() => { openProduct(r.product); setDetail({ date: d }); }}
                          style={{ display: 'block', lineHeight: 1.3 }}
                        >
                          <Tag color={yieldColor(y)} style={{ marginInlineEnd: 0 }}>{y.toFixed(1)}%</Tag>
                          <div style={{ fontSize: 12, color: '#64748b' }}>{c.pass}/{c.total}</div>
                        </a>
                      </AntTooltip>
                    );
                  },
                })),
              ]}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
              <Pagination
                current={currentPage}
                pageSize={pageSize}
                total={sortedProducts.length}
                showSizeChanger={false}
                onChange={setTablePage}
              />
            </div>
          </Card>
        )}
      </div>
    );
  }

  /* ============ Màn 2: chi tiết 1 sản phẩm ============ */
  return (
    <div>
      <Space align="center" style={{ marginBottom: 8 }}>
        <Button icon={<ArrowLeftOutlined />} onClick={returnToList}>{t('stats.back')}</Button>
        <Typography.Title level={3} style={{ margin: 0 }}>
          {t('stats.titleProduct', { p: product })}
        </Typography.Title>
      </Space>
      <div>
        {error && <Typography.Text type="danger">{(error as Error).message}</Typography.Text>}
        {isLoading && <Typography.Text type="secondary">{t('stats.loading')}</Typography.Text>}
      </div>

      <Card size="small" style={{ margin: '12px 0 16px' }}>
        <Space wrap>
          {rangePicker}
          <Segmented
            value={groupBy}
            onChange={(v) => setGroupBy(v as GroupBy)}
            options={[
              { label: t('stats.byDay'), value: 'day' },
              { label: t('stats.byWeek'), value: 'week' },
              { label: t('stats.byMonth'), value: 'month' },
            ]}
          />
        </Space>
      </Card>

      <Row gutter={[16, 16]}>
        <Col xs={12} md={6}><Card><Statistic title={t('stats.totalCheck')} value={s.total} /></Card></Col>
        <Col xs={12} md={6}><Card><Statistic title="PASS" value={s.pass} styles={{ content: { color: GREEN } }} /></Card></Col>
        <Col xs={12} md={6}><Card><Statistic title="FAIL" value={s.fail} styles={{ content: { color: RED } }} /></Card></Col>
        <Col xs={12} md={6}><Card><Statistic title="Yield" value={pct(s.pass, s.total)} precision={2} suffix="%" /></Card></Col>
      </Row>

      <Card title={t('stats.trend')} style={{ marginTop: 16 }}>
        <ResponsiveContainer width="100%" height={320}>
          <ComposedChart data={trend}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="bucket" />
            <YAxis yAxisId="left" />
            <YAxis yAxisId="right" orientation="right" domain={[0, 100]} unit="%" />
            <Tooltip />
            <Legend />
            <Bar yAxisId="left" dataKey="pass" name="PASS" stackId="a" fill={GREEN} />
            <Bar yAxisId="left" dataKey="fail" name="FAIL" stackId="a" fill={RED} />
            <Line yAxisId="right" type="monotone" dataKey="yield" name="Yield %" stroke="#1677ff" strokeWidth={2} />
          </ComposedChart>
        </ResponsiveContainer>
      </Card>

      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} lg={12}>
          <Card title={t('stats.byShift')}>
            <ResponsiveContainer width="100%" height={260}>
              <ComposedChart data={shiftSummary}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" />
                <YAxis yAxisId="left" />
                <YAxis yAxisId="right" orientation="right" domain={[0, 100]} unit="%" />
                <Tooltip />
                <Legend />
                <Bar yAxisId="left" dataKey="pass" name="PASS" stackId="a" fill={GREEN} />
                <Bar yAxisId="left" dataKey="fail" name="FAIL" stackId="a" fill={RED} />
                <Line yAxisId="right" type="monotone" dataKey="yield" name="Yield %" stroke="#1677ff" strokeWidth={2} />
              </ComposedChart>
            </ResponsiveContainer>
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card title={t('stats.pareto')}>
            <ResponsiveContainer width="100%" height={260}>
              <ComposedChart data={pareto}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="defectCode" />
                <YAxis yAxisId="left" />
                <YAxis yAxisId="right" orientation="right" domain={[0, 100]} unit="%" />
                <Tooltip />
                <Legend />
                <Bar yAxisId="left" dataKey="count" name={t('stats.defectCount')} fill={RED} />
                <Line yAxisId="right" type="monotone" dataKey="cumulative" name={t('stats.cumulative')} stroke="#fa8c16" strokeWidth={2} />
              </ComposedChart>
            </ResponsiveContainer>
          </Card>
        </Col>
      </Row>

      <Card title={t('stats.dayShift')} style={{ marginTop: 16 }}>
        <Table
          rowKey="date"
          dataSource={dayShift}
          pagination={{ pageSize: 10 }}
          columns={[
            {
              title: t('stats.colDate'),
              dataIndex: 'date',
              render: (v: string) => <a onClick={() => setDetail({ date: v })}>{dayjs(v).format('DD/MM/YYYY')}</a>,
            },
            { title: t('stats.shift1'), render: (_, r) => shiftCell(r.date, 1, r.s[1]) },
            { title: t('stats.shift2'), render: (_, r) => shiftCell(r.date, 2, r.s[2]) },
          ]}
        />
      </Card>

      <DayDetailDrawer
        key={`${detail?.date}-${detail?.shift ?? 0}`}
        date={detail?.date ?? null}
        initialShift={detail?.shift}
        product={product}
        onClose={() => setDetail(null)}
      />
    </div>
  );
}