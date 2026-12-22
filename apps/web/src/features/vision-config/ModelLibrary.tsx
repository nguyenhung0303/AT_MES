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
import './model-library.css';

type Source = { source: string; config: number | null; autoRun: number | null };
type Approval = { version: number; by: string; at: string; source: string };
type Model = { model: string; sources: Source[]; history: Approval[] };
type Catalog = { models: Model[]; time: string; admin: boolean };
type Pair = { config: string; autoRun: string; active: number; fingerprint: string; isCurrent: boolean };
const complete = (entry: Source) => !!entry.config && !!entry.autoRun;
const date = (s: string) => dayjs(s).format('DD/MM/YYYY HH:mm');
const pretty = (s: string) =>
  s.length > 1000000 ? s : JSON.stringify(JSON.parse(s.replace(/^\uFEFF/, '')), null, 2);

async function download(model: string, source: string, pair: Pair) {
  const { zipSync, strToU8 } = await import('fflate');
  const zip = zipSync(
    {
      ['config/' + model + '.json']: strToU8(pair.config),
      ['AutoRun/' + model + '.json']: strToU8(pair.autoRun),
    },
    { level: 0 },
  );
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
  const [pick, setPick] = useState<{ row: Model; source: string }>();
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
    m.history.length ? 'approved' : m.sources.some(complete) ? 'pending' : 'missing';
  const labels = {
    all: s('Tất cả', 'All', '全部'),
    approved: s('Đã duyệt', 'Approved', '已批准'),
    pending: s('Chờ duyệt', 'Pending', '待审核'),
    missing: s('Thiếu tệp', 'Incomplete', '缺少文件'),
  };
  const visible = all.filter(
    (m) =>
      (filter === 'all' || filter === status(m)) &&
      m.model.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const row = pick?.row;
  const model = row?.model;
  const source = pick?.source;
  const current = row?.history[0];
  const entry = row?.sources.find((x) => x.source === source);
  const archived = row?.history.find((x) => 'V' + x.version === source);
  const missing = entry && !complete(entry);
  const preview = useQuery({
    queryKey: ['model-preview', getUser(), model, source],
    enabled: !!pick && admin && !missing,
    queryFn: () => request<Pair>('models/preview', { model, source }),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const pair = !preview.isFetching && !preview.error ? preview.data : undefined;
  const name = (value: string) => (value === 'original' ? s('Bản đầu', 'Original', '初始版本') : value);
  function open(m: Model, source?: string) {
    setPick({ row: m, source: source ?? m.sources[0]?.source ?? 'V' + m.history[0].version });
  }
  async function approve() {
    if (!pair || !row || !source) return;
    const confirmed = await modal.confirm({
      title: s('Duyệt bản chuẩn', 'Approve model', '批准为标准版本') + ' · ' + row.model,
      content: (
        <div>
          <p>
            {name(source)} → V{pair.active + 1}
          </p>
          {s(
            'Lưu cả Config và AutoRun vào Approved. Bản cũ vẫn còn trong lịch sử. Máy sản xuất chưa tự nhận bản này.',
            'Save both files to Approved and keep prior versions. This does not deploy to stations.',
            '两个文件均保存到 Approved，保留历史版本。不会自动下发到设备。',
          )}
        </div>
      ),
      okText: s('Xác nhận duyệt', 'Confirm approval', '确认批准'),
      cancelText: s('Hủy', 'Cancel', '取消'),
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      const result = await request<Approval>('models/approve', {
        model: row.model,
        source,
        active: pair.active,
        fingerprint: pair.fingerprint,
      });
      msg.success(labels.approved + ' · ' + row.model + ' · V' + result.version);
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
  const sourceOptions = [
    ...(row?.sources.map((x) => ({
      value: x.source,
      label: name(x.source) + (!complete(x) ? ' · ' + labels.missing : ''),
    })) ?? []),
    ...(row?.history.map((x) => ({
      value: 'V' + x.version,
      label: 'V' + x.version + ' · ' + date(x.at) + ' · ' + x.by,
    })) ?? []),
  ];
  return (
    <div className="ml-root">
      {context}
      {holder}
      <Card className="ml-library">
        <div className="ml-toolbar">
          <div>
            <h3>{s('Thư viện model', 'Model library', '型号库')}</h3>
            <span className="ml-sub">
              VisionConfig / Incoming {listing.data && ' · ' + date(listing.data.time)}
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
            { title: 'Config', render: (_, m) => file(m.sources[0]?.config) },
            { title: 'AutoRun', render: (_, m) => file(m.sources[0]?.autoRun) },
            {
              title: s('Bản nhận', 'Received', '收到版本'),
              align: 'center',
              render: (_, m) => (
                <Tag color={m.sources.length > 1 ? 'blue' : undefined}>{m.sources.length}</Tag>
              ),
            },
            {
              title: s('Trạng thái', 'Status', '状态'),
              render: (_, m) => (
                <Tag color={{ pending: 'gold', approved: 'green', missing: 'orange' }[status(m)]}>
                  {labels[status(m)]}
                  {m.history.length ? ' · V' + m.history[0].version : ''}
                </Tag>
              ),
            },
            {
              title: s('Người duyệt', 'Reviewer', '审核人'),
              render: (_, m) =>
                m.history[0] ? (
                  <div>
                    {m.history[0].by}
                    <div className="ml-sub">{date(m.history[0].at)}</div>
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
                <Button
                  type={status(m) === 'pending' ? 'primary' : 'default'}
                  onClick={() => open(m, m.history[0] ? 'V' + m.history[0].version : undefined)}
                >
                  {status(m) === 'pending'
                    ? s('Xem và duyệt', 'Review', '查看并批准')
                    : s('Chi tiết', 'Details', '详情')}
                </Button>
              ),
            },
          ]}
        />
        <div className="ml-sub ml-note">
          {s(
            'Config và AutoRun hiển thị dung lượng bản nhận đầu tiên. Bản duyệt được lưu riêng trong Approved.',
            'Sizes refer to the first received pair. Approved copies are stored separately in Approved.',
            '文件大小为首个收到的版本。已批准版本单独保存在 Approved。',
          )}
        </div>
      </Card>
      {pick && admin && (
        <Modal
          open
          width={900}
          title={
            <div className="ml-name">
              <FolderFilled />
              {model}
            </div>
          }
          closable={!busy}
          onCancel={() => !busy && setPick(undefined)}
          footer={
            <Space wrap>
              <Button disabled={busy} onClick={() => setPick(undefined)}>
                {s('Đóng', 'Close', '关闭')}
              </Button>
              {pair && archived && (
                <Button
                  icon={<CloudDownloadOutlined />}
                  onClick={() =>
                    download(pick.row.model, pick.source, pair).catch((e) => msg.error(e.message))
                  }
                >
                  {s('Tải ZIP', 'Download ZIP', '下载 ZIP')}
                </Button>
              )}
              <Button type="primary" disabled={!pair || pair.isCurrent} loading={busy} onClick={approve}>
                {pair?.isCurrent
                  ? s('Đang là bản chuẩn', 'Current version', '当前版本')
                  : s('Duyệt bản này', 'Approve this pair', '批准此版本')}
              </Button>
            </Space>
          }
        >
          <div className="ml-toolbar ml-choice">
            <Select
              aria-label={s('Chọn phiên bản', 'Choose version', '选择版本')}
              value={source}
              disabled={busy}
              options={sourceOptions}
              onChange={(v) => open(pick.row, v)}
            />
            {current && (
              <Tag color="green">
                {s('Bản chuẩn', 'Current', '当前版本')} · V{current.version}
              </Tag>
            )}
          </div>
          {archived && (
            <div className="ml-sub">
              {name(archived.source)} · {archived.by} · {date(archived.at)}
            </div>
          )}
          {missing ? (
            <Alert
              showIcon
              type="warning"
              title={
                labels.missing +
                ' · ' +
                [!entry.config ? 'config.json' : '', !entry.autoRun ? 'AutoRun.json' : '']
                  .filter(Boolean)
                  .join(', ')
              }
            />
          ) : preview.error ? (
            <Alert type="error" showIcon title={preview.error.message} />
          ) : !pair ? (
            <Spin />
          ) : (
            <Tabs
              items={(['config', 'autoRun'] as const).map((k) => ({
                key: k,
                label: k === 'config' ? 'config.json' : 'AutoRun.json',
                children: <pre className="ml-json">{pretty(pair[k])}</pre>,
              }))}
            />
          )}
        </Modal>
      )}
    </div>
  );
}
