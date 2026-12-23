// Build the edit log from the same two immutable versions used by the JSON view.
import type { Lang } from '../../i18n/translations';

type Pair = { config: string | null; autoRun: string | null };
type RecordValue = Record<string, unknown>;
export type Change = {
  file: 'Config' | 'AutoRun';
  path: string[];
  field: string;
  summary?: string;
  action?: 'add' | 'remove' | 'identity' | 'move' | 'resize' | 'rotate' | 'edit';
  key?: string;
  from?: string;
  to?: string;
};

const labels = new Map<string, [string, string]>(
  Object.entries<[string, string]>({
    Name: ['Tên', '名称'],
    Title: ['Tiêu đề', '标题'],
    Description: ['Mô tả', '描述'],
    IsEnabled: ['Kích hoạt', '启用'],
    AlgorithmType: ['Thuật toán', '算法'],
    Type: ['Kiểu', '类型'],
    Kind: ['Loại bước', '步骤类型'],
    ExposureTime: ['Thời gian phơi sáng', '曝光时间'],
    Gain: ['Độ khuếch đại', '增益'],
    RotationAngle: ['Góc xoay ảnh', '图像角度'],
    CameraSerialNumber: ['Serial camera', '相机序列号'],
    CameraType: ['Loại camera', '相机类型'],
    SampleImagePath: ['Ảnh mẫu', '样本图像'],
    Width: ['Chiều rộng', '宽度'],
    Height: ['Chiều cao', '高度'],
    Angle: ['Góc xoay', '角度'],
    Radius: ['Bán kính', '半径'],
    CenterX: ['Tâm X', '中心 X'],
    CenterY: ['Tâm Y', '中心 Y'],
    Rectangle: ['Chữ nhật', '矩形'],
    Circle: ['Hình tròn', '圆形'],
    Polygon: ['Đa giác', '多边形'],
    Points: ['Đỉnh', '顶点'],
    MinScore: ['Điểm khớp tối thiểu', '最低匹配分数'],
    NumMatches: ['Số kết quả khớp', '匹配数量'],
    AngleMin: ['Góc nhỏ nhất', '最小角度'],
    AngleMax: ['Góc lớn nhất', '最大角度'],
    MinDistance: ['Khoảng cách nhỏ nhất', '最小距离'],
    MaxDistance: ['Khoảng cách lớn nhất', '最大距离'],
    InvertResult: ['Đảo kết quả', '反转结果'],
    Threshold: ['Ngưỡng', '阈值'],
    EdgeThreshold: ['Ngưỡng cạnh', '边缘阈值'],
    MinCount: ['Số lượng tối thiểu', '最少数量'],
    MaxCount: ['Số lượng tối đa', '最大数量'],
    MinGlueArea: ['Diện tích keo tối thiểu', '最小胶水面积'],
    MaxGlueArea: ['Diện tích keo tối đa', '最大胶水面积'],
    NoiseFilterArea: ['Diện tích lọc nhiễu', '降噪面积'],
    TrainedRegion: ['Vùng đã Train', '训练区域'],
    DefectCode: ['Mã lỗi', '缺陷编号'],
    DefectName: ['Tên lỗi', '缺陷名称'],
    Properties: ['Thông số', '参数'],
    Nodes: ['Bước', '步骤'],
    Connections: ['Kết nối', '连线'],
    Comments: ['Ghi chú', '注释'],
    Text: ['Nội dung', '内容'],
    Inspections: ['Kiểm tra', '检测'],
    Outputs: ['Đầu ra', '输出'],
    Steps: ['Bước xử lý', '处理步骤'],
    Position: ['Thứ tự', '顺序'],
    Address: ['Địa chỉ', '地址'],
    DelayMs: ['Thời gian chờ (ms)', '延迟 (ms)'],
    None: ['Không dùng', '无'],
    FOVs: ['FOV', 'FOV'],
  }),
);

// Ordinals stored by InspectionAlgorithmType and ROIType in VISION V3.
const algorithms = [
  'None',
  'ShapeMatching',
  'TemplateMatching',
  'BlobAnalysis',
  'HsvColorFilter',
  'QrCodeReading',
  'BarcodeReading',
  'CircleMatching',
  'DistanceMeasurement',
  'MultiTemplateMatching',
  'FindLine',
  'InspectionIntersection',
  'InspectionPointDistance',
  'DeepOcrReading',
];
const shapes = ['Rectangle', 'Polygon', 'Circle'];
const roiFields = new Set(['X', 'Y', 'CenterX', 'CenterY', 'Width', 'Height', 'Radius', 'Angle']);

// Compare geometry at the same precision as the log. The raw JSON and tooltips
// still retain all digits, even for parameters outside the ROI.
export function displayValue(row: Change, value?: string) {
  if (value === undefined || !row.key || !roiFields.has(row.key) || !isRoiField(row)) return value;
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(2).replace(/^-0\.00$/, '0.00') : value;
}

function isRoiField(row: Change) {
  return row.file === 'Config' && (row.path[2] === 'ROI' || row.path[2]?.startsWith('ROI · '));
}

const runtime = new Set([
  'CountPass',
  'CountFail',
  'PercentPass',
  'LastAutoResetTime',
  'LastCycleTimeSeconds',
]);
const isObject = (x: unknown): x is RecordValue => x !== null && typeof x === 'object' && !Array.isArray(x);
const named = (x: RecordValue) => String(x.Name || x.Title || '').trim();
const parse = (text: string | null): unknown => (text ? JSON.parse(text.replace(/^\uFEFF/, '')) : undefined);

function nodeNames(doc: unknown) {
  const names = new Map<string, string>();
  if (isObject(doc) && Array.isArray(doc.Nodes))
    for (const node of doc.Nodes)
      if (isObject(node) && node.Id) names.set(String(node.Id), named(node) || String(node.Id));
  return names;
}

// Use stable IDs, not array offsets, for FOVs, inspections, steps, nodes and comments.
// Coordinates in polygon point arrays have no IDs and are numbered from 1.
function indexItems(items: unknown[], key: string) {
  const entries = new Map<string, { item: unknown; index: number }>();
  items.forEach((item, index) => {
    let id = 'index:' + index;
    if (isObject(item)) {
      if (key === 'Connections') id = JSON.stringify([item.FromNodeId, item.FromPort, item.ToNodeId]);
      else if (item.Id) id = 'id:' + item.Id;
      else if (named(item)) id = 'name:' + named(item);
    }
    if (entries.has(id)) id += ':' + index;
    entries.set(id, { item, index });
  });
  return entries;
}

// Match regenerated inspection IDs only when the name is unique on both sides
// of this FOV and neither ID still has a match. Preserve the actual list order.
function matchInspections(left: ReturnType<typeof indexItems>, right: ReturnType<typeof indexItems>) {
  function names(entries: typeof left) {
    const result = new Map<string, string>();
    for (const [id, { item }] of entries) {
      if (!isObject(item)) continue;
      const name = named(item);
      if (name) result.set(name, result.has(name) ? '' : id);
    }
    return result;
  }
  const oldNames = names(left),
    newNames = names(right);
  const aliases = new Map<string, string>();
  for (const [name, newId] of newNames) {
    const oldId = oldNames.get(name);
    if (oldId && newId && !left.has(newId) && !right.has(oldId)) aliases.set(newId, oldId);
  }
  return new Map([...right].map(([id, entry]) => [aliases.get(id) ?? id, entry]));
}

export function modelChanges(before: Pair, after: Pair, lang: Lang) {
  const tr = (vi: string, en: string, zh: string) => (lang === 'vi' ? vi : lang === 'zh' ? zh : en);
  function label(key: string) {
    const words = labels.get(key);
    const raw = key
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/^Hsv /, 'HSV ')
      .replace(/^Qr /, 'QR ');
    return words ? tr(words[0], raw, words[1]) : raw;
  }
  const algorithmNames = new Set(algorithms.map(label));
  const rows: Change[] = [];
  let limited = false;
  const limit = 2000;
  for (const slot of ['config', 'autoRun'] as const) {
    if (before[slot] === after[slot]) continue;
    const file = slot === 'config' ? 'Config' : 'AutoRun';
    if (!before[slot] || !after[slot]) {
      rows.push({
        file,
        path: [],
        field: file,
        from: before[slot] ? file + '.json' : undefined,
        to: after[slot] ? file + '.json' : undefined,
      });
      continue;
    }
    if (before[slot].length + after[slot].length > 8000000) {
      limited = true;
      continue;
    }
    const first = parse(before[slot]),
      last = parse(after[slot]);
    const oldNames = nodeNames(first),
      newNames = nodeNames(last);
    function value(key: string, x: unknown, parent: string) {
      if (x === undefined || x === null) return undefined;
      if (typeof x === 'boolean') return x ? tr('Bật', 'On', '开启') : tr('Tắt', 'Off', '关闭');
      if (typeof x === 'number') {
        if (key === 'AlgorithmType' && algorithms[x]) return label(algorithms[x]);
        if (key === 'Type' && parent === 'ROI' && shapes[x]) return label(shapes[x]);
      }
      if (typeof x === 'object') return JSON.stringify(x);
      return String(x) === '' ? '""' : String(x);
    }
    function add(path: string[], field: string, from?: string, to?: string, key?: string) {
      if (rows.length >= limit) {
        limited = true;
        return;
      }
      const row: Change = { file, path, field, from, to, key };
      if (
        isRoiField(row) &&
        key &&
        roiFields.has(key) &&
        from !== undefined &&
        to !== undefined &&
        (Math.abs(Number(from) - Number(to)) < 1e-9 || displayValue(row, from) === displayValue(row, to))
      )
        return;
      rows.push(row);
    }
    function event(path: string[], action: Change['action'], summary: string, from?: string, to?: string) {
      if (rows.length >= limit) {
        limited = true;
        return;
      }
      rows.push({ file, path, action, summary, field: summary, from, to });
    }

    // Label only fields belonging to this inspection. Keep the full parameter
    // values in the change record for search and precision tooltips.
    function describeInspection(start: number, path: string[]) {
      const [fov, inspection] = path;
      const where = tr(inspection + ' tại ' + fov, inspection + ' in ' + fov, fov + ' 的 ' + inspection);
      const roiRows: Change[] = [];
      for (const row of rows.slice(start)) {
        if (row.summary) continue;
        const section = row.path[2];
        if (isRoiField(row)) {
          roiRows.push(row);
          const roi = section === 'ROI' ? 'ROI' : section.replace(' · ', ' ');
          const target = tr(roi + ' của ' + where, roi + ' of ' + where, where + ' 的 ' + roi);
          const k = row.key ?? '';
          if (['X', 'Y', 'CenterX', 'CenterY'].includes(k)) {
            row.action = 'move';
            row.summary = tr('Đã di chuyển ' + target, 'Moved ' + target, '已移动' + target);
          } else if (['Width', 'Height', 'Radius'].includes(k)) {
            row.action = 'resize';
            row.summary = tr('Đã đổi kích thước ' + target, 'Resized ' + target, '已调整大小 ' + target);
          } else if (k === 'Angle') {
            row.action = 'rotate';
            row.summary = tr('Đã xoay ' + target, 'Rotated ' + target, '已旋转' + target);
          } else {
            row.action = 'edit';
            row.summary = tr('Đã sửa ' + target, 'Edited ' + target, '已修改' + target);
          }
          if (row.path.length > 4) row.field = row.path.slice(4).join(' · ') + ' · ' + row.field;
        } else if (section && algorithmNames.has(section)) {
          row.action = 'edit';
          row.summary = tr(
            'Đã sửa ' + section + ' của ' + where,
            'Edited ' + section + ' of ' + where,
            '已修改' + where + ' 的 ' + section,
          );
          if (row.path.length > 3) row.field = row.path.slice(3).join(' · ') + ' · ' + row.field;
        }
      }
      // A drag can change both origin and size. Show one heading per inspection.
      if (roiRows.some((row) => row.action !== roiRows[0].action)) {
        const roi = roiRows[0].path[2].replace(' · ', ' ');
        const summary = tr(
          'Đã sửa ' + roi + ' của ' + where,
          'Edited ' + roi + ' of ' + where,
          where + ' 的 ' + roi + ' 已修改',
        );
        for (const row of roiRows) {
          row.action = 'edit';
          row.summary = summary;
        }
      }
    }
    function walk(a: unknown, b: unknown, path: string[], key: string, parent = '') {
      if (a === b || (a == null && b == null)) return;
      if (rows.length >= limit || path.length > 48) {
        limited = true;
        return;
      }
      if ((Array.isArray(a) || a == null) && (Array.isArray(b) || b == null)) {
        const left = indexItems(a ?? [], key);
        const indexed = indexItems(b ?? [], key);
        const right = key === 'Inspections' ? matchInspections(left, indexed) : indexed;
        const shared = [...left.keys()].filter((id) => right.has(id));
        const sequence = [...right.keys()].filter((id) => left.has(id));
        if (key !== 'Connections' && shared.some((id, i) => sequence[i] !== id)) {
          const order = (list: string[]) =>
            list
              .map((id) => {
                const entry = right.get(id)!;
                return isObject(entry.item) ? named(entry.item) || id : id;
              })
              .join(' → ');
          add(path, label('Position') + ' · ' + label(key), order(shared), order(sequence));
        }
        const duplicateNames = new Set<string>();
        const seenNames = new Map<string, string>();
        for (const [id, { item }] of [...right, ...left]) {
          if (!isObject(item)) continue;
          const name = named(item);
          if (name && seenNames.has(name) && seenNames.get(name) !== id) duplicateNames.add(name);
          seenNames.set(name, id);
        }
        for (const id of new Set([...right.keys(), ...left.keys()])) {
          const previous = left.get(id),
            next = right.get(id);
          const item = next ?? previous!;
          const obj = isObject(item.item) ? item.item : undefined;
          const index = item.index + 1;
          const name = obj && named(obj);
          const title = name && duplicateNames.has(name) ? name + ' (#' + index + ')' : name;
          const heading = title
            ? key === 'FOVs' && !/^FOV/i.test(title)
              ? 'FOV · ' + title
              : title
            : label(key) + ' ' + index;
          if (!previous || !next) {
            if (key === 'Inspections' && obj) {
              const fov = path[0];
              const subject = tr(
                'mục kiểm tra ' + heading + ' tại ' + fov,
                'inspection ' + heading + ' in ' + fov,
                fov + ' 的检测项 ' + heading,
              );
              const summary = next
                ? tr('Đã thêm ' + subject, 'Added ' + subject, '已添加' + subject)
                : tr('Đã xóa ' + subject, 'Removed ' + subject, '已删除' + subject);
              event(
                path,
                next ? 'add' : 'remove',
                summary,
                previous ? heading : undefined,
                next ? heading : undefined,
              );
            } else if (key === 'Connections' && obj) {
              const names = next ? newNames : oldNames;
              const node = (v: unknown) => names.get(String(v)) ?? String(v);
              const link =
                node(obj.FromNodeId) + ' [' + String(obj.FromPort ?? 'Out') + '] → ' + node(obj.ToNodeId);
              add(path, label(key), previous ? link : undefined, next ? link : undefined);
            } else {
              const text = title || value(key, item.item, parent);
              add(path, title ? label(key) : heading, previous ? text : undefined, next ? text : undefined);
            }
          } else if (obj && key === 'Inspections' && isObject(previous.item)) {
            const group = [...path, heading];
            const start = rows.length;
            if (previous.item.Id !== obj.Id) {
              event(
                group,
                'identity',
                tr(
                  heading + ' tại ' + path[0] + ' có cùng tên nhưng khác ID',
                  heading + ' in ' + path[0] + ' has the same name but a different ID',
                  path[0] + ' 的 ' + heading + ' 名称相同，ID 不同',
                ),
              );
            }
            walk(previous.item, next.item, group, '', key);
            describeInspection(start, group);
          } else if (obj) walk(previous.item, next.item, [...path, heading], '', key);
          else walk(previous.item, next.item, path, heading, key);
        }
        return;
      }
      if ((isObject(a) || a == null) && (isObject(b) || b == null)) {
        const left: RecordValue = a ?? {},
          right: RecordValue = b ?? {};
        let heading = label(key);
        if (key === 'ROI') {
          const name = named(right) || named(left);
          if (name && name !== 'ROI') heading += ' · ' + name;
          if (!a || !b) {
            const shape = value('Type', (b ? right : left).Type, 'ROI');
            const roi = heading + (shape ? ' (' + shape + ')' : '');
            const target = tr(
              roi + ' của ' + path[1] + ' tại ' + path[0],
              roi + ' of ' + path[1] + ' in ' + path[0],
              path[0] + ' 的 ' + path[1] + ' · ' + roi,
            );
            event(
              path,
              b ? 'add' : 'remove',
              b
                ? tr('Đã thêm ' + target, 'Added ' + target, '已添加' + target)
                : tr('Đã xóa ' + target, 'Removed ' + target, '已删除' + target),
              a ? shape : undefined,
              b ? shape : undefined,
            );
            return;
          }
        }
        const group = key ? [...path, heading] : path;
        for (const child of new Set([...Object.keys(left), ...Object.keys(right)])) {
          if (!path.length && !key && slot === 'config' && runtime.has(child)) continue;
          // VISION recalculates these offsets on ROI edits and anchor training.
          // Explicit AnchorMode and AnchorInspectionId edits still appear.
          if (parent === 'Inspections' && child === 'AnchorBaseline') continue;
          if (key === 'HsvColorFilter' && child === 'LastPixelCount') continue;
          if (child === 'Id' && (key === 'ROI' || parent === 'Inspections')) continue;
          if (
            key === 'ROI' &&
            left.Type != null &&
            right.Type != null &&
            left.Type !== right.Type &&
            shapes.includes(child)
          )
            continue;
          walk(
            Object.hasOwn(left, child) ? left[child] : undefined,
            Object.hasOwn(right, child) ? right[child] : undefined,
            group,
            child,
            key,
          );
        }
        return;
      }
      const field = key === 'Type' && parent === 'ROI' ? tr('Hình dạng', 'Shape', '形状') : label(key);
      add(path, field, value(key, a, parent), value(key, b, parent), key);
    }
    walk(first, last, [], '');
  }
  return { rows, limited };
}
