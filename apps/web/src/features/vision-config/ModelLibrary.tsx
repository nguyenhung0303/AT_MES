import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Card,
  Empty,
  Input,
  Modal,
  Select,
  Space,
  Spin,
  Table,
  Tabs,
  Tag,
  message,
} from 'antd';
import {
  CheckCircleFilled,
  CloudDownloadOutlined,
  ExclamationCircleFilled,
  FolderFilled,
  ReloadOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { getUser } from '../../auth';
import { useI18n } from '../../i18n/useI18n';
import { request } from './configApi';
import ModelChangeLog from './ModelChangeLog';
import ModelDiff from './ModelDiff';
import './model-library.css';

type Source = { source: string; config: number | null; autoRun: number | null };
type Revision = Source & { version: number; by: string; at: string; savedAt?: string; kind?: string };
type Model = { model: string; sources: Source[]; history: Revision[]; failures: number };
type Catalog = { models: Model[]; time: string; admin: boolean };
type Pair = {
  config: string | null;
  autoRun: string | null;
  active: number;
  fingerprint: string;
  isCurrent: boolean;
};
const complete = (entry: Source) => !!entry.config && !!entry.autoRun;
const date = (s: string) => dayjs(s).format('DD/MM/YYYY HH:mm:ss');
async function download(model: string, source: string, pair: Pair) {
  const { zipSync, strToU8 } = await import('fflate');
  const entries: Record<string, Uint8Array> = {};
  if (pair.config) entries['config/' + model + '.json'] = strToU8(pair.config);
  if (pair.autoRun) entries['AutoRun/' + model + '.json'] = strToU8(pair.autoRun);
  const zip = zipSync(entries, { level: 0 });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([zip as BlobPart], { type: 'application/zip' }));
  a.download = model + '-' + source + '.zip';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

export default function ModelLibrary() {
  const { lang } = useI18n();
  const s = (vi: string, en: string, zh: string) => (lang === 'vi' ? vi : lang === 'zh' ? zh : en);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [pick, setPick] = useState<{ row: Model; source: string; base?: string }>();
  const [busy, setBusy] = useState(false);
  const [modal, context] = Modal.useModal();
  const [msg, holder] = message.useMessage();
  const listing = useQuery({
    queryKey: ['model-library', getUser()],
    queryFn: () => request<Catalog>('models'),
    refetchInterval: pick ? false : 30000,
    retry: 1,
  });
  const admin = listing.data?.admin === true;
  const all = listing.data?.models ?? [];
  const status = (m: Model) =>
    m.failures ? 'failed' : m.history[0] && complete(m.history[0]) ? 'saved' : 'missing';
  const labels = {
    all: s('Tất cả', 'All', '全部'),
    saved: s('Đã lưu', 'Saved', '已保存'),
    missing: s('Thiếu tệp', 'Incomplete', '缺少文件'),
    failed: s('Lỗi nhận tệp', 'Import error', '导入错误'),
  };
  const historyLabel = s('Lịch sử', 'History', '历史版本');
  const restoreLabel = s('Khôi phục bản này', 'Restore this version', '恢复此版本');
  const original = s('Bản đầu', 'Original', '初始版本');
  const name = (id: string) => (id === 'original' ? original : id);
  const visible = all.filter(
    (m) =>
      (filter === 'all' || filter === status(m)) &&
      m.model.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const row = pick?.row,
    model = row?.model,
    source = pick?.source,
    base = pick?.base;
  function open(m: Model, id?: string) {
    const selected = id ?? (m.history.length ? 'V' + m.history[0].version : m.sources[0]?.source);
    if (!selected) return;
    const index = m.history.findIndex((x) => 'V' + x.version === selected);
    const compare = m.history[index + 1];
    setPick({ row: m, source: selected, base: compare ? 'V' + compare.version : undefined });
  }
  const versions = [
    ...(row?.history ?? []).map((r) => ({
      value: 'V' + r.version,
      title: 'V' + r.version,
      date: date(r.savedAt || r.at),
      sub:
        (r.kind === 'restore'
          ? s('Khôi phục từ ', 'Restored from ', '恢复自 ') + name(r.source)
          : r.kind === 'original'
            ? original
            : r.kind || '') + (r.by ? ' · ' + r.by : ''),
    })),
    ...(row?.sources ?? [])
      .filter((x) => x.source !== 'original' || !row?.history.some((h) => h.source === 'original'))
      .map((x) => ({
        value: x.source,
        title: name(x.source),
        date: '',
        sub: complete(x) ? s('Bản sao ban đầu', 'Initial copy', '初始副本') : labels.missing,
      })),
  ];
  const query = (id?: string) => ({
    queryKey: ['model-preview', getUser(), model, id, row?.history[0]?.version],
    enabled: !!id && admin,
    queryFn: () => request<Pair>('models/preview', { model, source: id }),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const preview = useQuery(query(source)),
    baseline = useQuery(query(base));
  const pair = preview.data,
    before = baseline.data;
  const stale = pair && pair.active !== (row?.history[0]?.version ?? 0);
  async function restore() {
    if (!pair || !row || !source || stale) return;
    const confirmed = await modal.confirm({
      title: restoreLabel + ' · ' + row.model,
      content: (
        <div>
          <p>
            {name(source)} → V{pair.active + 1}
          </p>
          {s(
            'Tạo bản mới từ Config và AutoRun, giữ toàn bộ lịch sử. Các máy dùng VisionHistory có model cùng tên sẽ nhận bản này khi mở lại VISION nếu đây vẫn là bản mới nhất.',
            'Keep all versions and restore Config and AutoRun. Stations using VisionHistory with this model will apply this version on restart if it is still the latest.',
            '保留历史版本并恢复配置和自动运行。如仍为最新版本，使用 VisionHistory 的同名型号将在重启后更新。',
          )}
        </div>
      ),
      okText: s('Khôi phục', 'Restore', '恢复'),
      cancelText: s('Hủy', 'Cancel', '取消'),
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      const result = await request<Revision>('models/restore', {
        model: row.model,
        source,
        active: pair.active,
        fingerprint: pair.fingerprint,
      });
      msg.success(s('Đã khôi phục', 'Restored', '已恢复') + ' · ' + row.model + ' · V' + result.version);
      setPick(undefined);
      await listing.refetch();
    } catch (e) {
      msg.error((e as Error).message);
      setPick(undefined);
      await listing.refetch();
    } finally {
      setBusy(false);
    }
  }
  const file = (bytes?: number | null) =>
    bytes ? (
      <span className="ml-file">
        <CheckCircleFilled /> {Math.max(0.1, bytes / 1024).toFixed(1)} KB
      </span>
    ) : (
      <span className="ml-file ml-missing">
        <ExclamationCircleFilled /> {s('Thiếu', 'Missing', '缺少')}
      </span>
    );
  return (
    <div className="ml-root">
      {context}
      {holder}
      <Card className="ml-library">
        <div className="ml-toolbar">
          <div>
            <h3>{s('Thư viện model', 'Model library', '型号库')}</h3>
            <span className="ml-sub">
              {s('Tự lưu phiên bản mỗi lần bấm Save', 'A version for every Save', '每次保存生成一个版本')}{' '}
              {listing.data && ' · ' + date(listing.data.time)}
            </span>
          </div>
          <Space wrap>
            <Input
              prefix={<SearchOutlined />}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              allowClear
              placeholder={s('Tìm tên model', 'Find a model', '搜索型号')}
            />
            <Button icon={<ReloadOutlined />} loading={listing.isFetching} onClick={() => listing.refetch()}>
              {s('Làm mới', 'Refresh', '刷新')}
            </Button>
          </Space>
        </div>
        <div className="ml-filters">
          {Object.entries(labels).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={key === filter} onClick={() => setFilter(key)}>
              {label} <b>{key === 'all' ? all.length : all.filter((m) => status(m) === key).length}</b>
            </button>
          ))}
        </div>
        {listing.error && <Alert showIcon type="error" title={listing.error.message} />}
        <Table<Model>
          rowKey="model"
          loading={listing.isLoading}
          dataSource={visible}
          scroll={{ x: 880 }}
          pagination={{ pageSize: 12, showSizeChanger: false, hideOnSinglePage: true }}
          locale={{
            emptyText: (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  all.length
                    ? s('Không tìm thấy model phù hợp.', 'No results.', '没有匹配的型号。')
                    : s(
                        'Chưa có model trong VisionConfig/Incoming. Mở VISION để gửi bản gốc.',
                        'No models in Incoming. Start VISION to send a backup.',
                        'Incoming 中暂无型号，请启动 VISION 发送备份。',
                      )
                }
              />
            ),
          }}
          columns={[
            {
              title: 'Model',
              render: (_, m) => (
                <div className="ml-name">
                  <FolderFilled />
                  <b>{m.model}</b>
                </div>
              ),
            },
            { title: 'Config', render: (_, m) => file((m.history[0] ?? m.sources[0])?.config) },
            { title: 'AutoRun', render: (_, m) => file((m.history[0] ?? m.sources[0])?.autoRun) },
            {
              title: s('Phiên bản', 'Version', '版本'),
              render: (_, m) => (
                <Tag color={status(m) === 'saved' ? 'green' : 'orange'}>
                  {m.history.length ? 'V' + m.history[0].version + ' · ' : ''}
                  {labels[status(m)]}
                </Tag>
              ),
            },
            {
              title: s('Lưu gần nhất', 'Last saved', '最近保存'),
              render: (_, m) =>
                m.history[0] ? (
                  <div>
                    {m.history[0].by}
                    <div className="ml-sub">{date(m.history[0].savedAt || m.history[0].at)}</div>
                  </div>
                ) : (
                  '—'
                ),
            },
            {
              title: s('Thao tác', 'Actions', '操作'),
              hidden: !admin,
              align: 'right',
              render: (_, m) => (
                <Button disabled={!m.history.length && !m.sources.length} onClick={() => open(m)}>
                  {historyLabel}
                </Button>
              ),
            },
          ]}
        />
      </Card>
      <Modal
        open={!!row}
        width={1080}
        title={historyLabel + ' · ' + model}
        destroyOnHidden
        onCancel={() => {
          if (!busy) setPick(undefined);
        }}
        footer={
          <Space wrap>
            <Button
              icon={<CloudDownloadOutlined />}
              disabled={!pair}
              onClick={() => pair && model && source && download(model, source, pair)}
            >
              {s('Tải ZIP', 'Download ZIP', '下载 ZIP')}
            </Button>
            <Button
              type="primary"
              disabled={!pair?.config || !pair.autoRun || pair.isCurrent || stale || !!preview.error}
              loading={busy}
              onClick={restore}
            >
              {restoreLabel}
            </Button>
          </Space>
        }
      >
        {row && pick && (
          <div className="ml-history">
            <div className="ml-timeline">
              {versions.map((item) => (
                <button
                  type="button"
                  key={item.value}
                  aria-pressed={source === item.value}
                  onClick={() => open(row, item.value)}
                >
                  <strong>{item.title}</strong>{' '}
                  {row.history.length > 0 && 'V' + row.history[0].version === item.value && (
                    <Tag color="blue">{s('Mới nhất', 'Latest', '最新')}</Tag>
                  )}
                  <div className="ml-sub">{item.date}</div>
                  <div>{item.sub}</div>
                </button>
              ))}
            </div>
            <div className="ml-detail">
              {row.failures > 0 && (
                <Alert
                  type="warning"
                  showIcon
                  title={s('Số gói chưa nhập được', 'Failed imports', '导入失败') + ' · ' + row.failures}
                />
              )}
              {stale && (
                <Alert
                  type="warning"
                  showIcon
                  title={s(
                    'Có phiên bản mới. Đóng và làm mới danh sách.',
                    'New version available. Close and refresh the list.',
                    '有新版本，请关闭并刷新列表。',
                  )}
                />
              )}
              <div className="ml-toolbar">
                <strong>{name(pick.source)}</strong>
                <Space wrap>
                  {s('So sánh với', 'Compare with', '对比版本')}
                  <Select
                    style={{ width: 180 }}
                    value={base ?? ''}
                    onChange={(value) => setPick({ ...pick, base: value || undefined })}
                    options={[
                      { value: '', label: s('Xem nội dung', 'View only', '仅查看') },
                      ...versions
                        .filter((v) => v.value !== source)
                        .map((v) => ({ value: v.value, label: v.title })),
                    ]}
                  />
                </Space>
              </div>
              {preview.error || baseline.error ? (
                <Alert type="error" showIcon title={(preview.error || baseline.error)?.message} />
              ) : !pair || (base && !before) ? (
                <Spin />
              ) : (
                <>
                  {(!pair.config || !pair.autoRun) && (
                    <Alert
                      type="warning"
                      title={
                        labels.missing +
                        ' · ' +
                        (!pair.config ? 'Config' : 'AutoRun') +
                        ' · ' +
                        s('Chỉ xem và tải ZIP', 'View and download only', '仅可查看和下载')
                      }
                    />
                  )}
                  <Tabs
                    key={JSON.stringify([source, base])}
                    items={[
                      ...(before && base
                        ? [
                            {
                              key: 'log',
                              label: s('Nhật ký chỉnh sửa', 'Change log', '修改日志'),
                              children: (
                                <ModelChangeLog
                                  before={before}
                                  after={pair}
                                  base={name(base)}
                                  source={name(pick.source)}
                                />
                              ),
                            },
                          ]
                        : []),
                      ...(['config', 'autoRun'] as const).map((key) => ({
                        key,
                        label: (
                          <Space>
                            {key === 'config' ? 'Config' : 'AutoRun'}
                            {before && before[key] !== pair[key] && (
                              <Tag color="blue">{s('Đã sửa', 'Changed', '已更改')}</Tag>
                            )}
                          </Space>
                        ),
                        children: <ModelDiff key={base} before={before?.[key]} after={pair[key]} />,
                      })),
                    ]}
                  />
                </>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
