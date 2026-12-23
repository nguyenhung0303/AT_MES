import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Card,
  Empty,
  Input,
  Modal,
  Progress,
  Select,
  Segmented,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  CloudUploadOutlined,
  FolderOpenOutlined,
  DesktopOutlined,
  DownloadOutlined,
  KeyOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useI18n } from '../../i18n/useI18n';
import { getUser } from '../../auth';
import { compare, download, manifest, recipeFiles, request, upload } from './configApi';
import type { Entry, Overview, Station, Version } from './configApi';
import VisionOtp from './VisionOtp';
import ModelLibrary from './ModelLibrary';
import './vision-config.css';

const version = (v?: number | null) => (v ? 'V' + v : '—');
const time = (s?: string) => (s ? dayjs(s).format('DD/MM/YYYY HH:mm:ss') : '—');
const size = (bytes: number) =>
  bytes < 1024
    ? bytes + ' B'
    : bytes < 1048576
      ? (bytes / 1024).toFixed(1) + ' KB'
      : (bytes / 1048576).toFixed(1) + ' MB';
const pending = (m: Station) => m.history.filter((x) => x.status === 'pending').length;
const summary = (m: Station) => m.history.find((x) => x.version === m.active) ?? m.history[0];

export default function VisionConfigPage() {
  const { t, lang } = useI18n();
  const s = (vi: string, en: string, zh: string) => (lang === 'vi' ? vi : lang === 'zh' ? zh : en);
  const [tab, setTab] = useState('models');
  const access = useQuery({
    queryKey: ['vision-config', getUser()],
    queryFn: () => request<Overview>('machines'),
    staleTime: 30000,
    retry: false,
  });
  const admin = access.data?.admin === true;
  return (
    <div className="vc-page">
      <div className="vc-heading">
        <Typography.Title level={3}>{t('menu.config')}</Typography.Title>
        <Segmented value={tab} onChange={setTab} options={[
          {value: 'models', icon: <FolderOpenOutlined />, label: s('Theo model', 'Models', '按型号')},
          ...(admin ? [{value: 'otp', icon: <KeyOutlined />, label: s('Tài khoản VISION', 'VISION accounts', 'VISION 账号')}] : []),
          {value: 'stations', icon: <DesktopOutlined />, label: s('Máy sản xuất', 'Stations', '生产设备')},
        ]} />
      </div>
      {tab === 'otp' && admin ? <VisionOtp /> : tab === 'stations' ? <StationManager /> : <ModelLibrary />}
    </div>
  );
}

function StationManager() {
  const { lang } = useI18n();
  const s = (vi: string, en: string, zh: string) => (lang === 'vi' ? vi : lang === 'zh' ? zh : en);
  const [name, setName] = useState('');
  const [pick, setPick] = useState<{ id: string; v?: number; base?: number }>({ id: '' });
  const [filter, setFilter] = useState('');
  const [note, setNote] = useState('');
  const [files, setFiles] = useState<ReturnType<typeof recipeFiles>>([]);
  const [secret, setSecret] = useState<{ id: string; token: string }>();
  const [modal, setModal] = useState<
    'register' | 'upload' | 'copy' | 'rotate' | 'approve' | 'reject' | 'restore'
  >();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number>();
  const [diff, setDiff] = useState<{ path: string; value: string }>();
  const [msg, holder] = message.useMessage();
  const listing = useQuery({
    queryKey: ['vision-config', getUser()],
    queryFn: () => request<Overview>('machines'),
    refetchInterval: modal || busy ? false : 30000,
    retry: 1,
  });
  const data = listing.data,
    admin = data?.admin === true;
  const all = data?.machines ?? [];
  const visible = all.filter((m) =>
    [m.id, m.report?.model, ...(summary(m)?.models || [])]
      .join(' ')
      .toLowerCase()
      .includes(filter.toLowerCase().trim()),
  );
  const selected = visible.find((m) => m.id === pick.id) ?? visible[0];
  const id = selected?.id;
  const item =
    selected?.history.find((h) => h.version === pick.v && id === pick.id) ??
    selected?.history.find((h) => h.status === 'pending') ??
    selected?.history[0];
  const base =
    (pick.id === id && pick.v === item?.version ? pick.base : undefined) ??
    (item?.version === selected?.active ? item?.base : selected?.active) ??
    0;
  const details = useQuery({
    queryKey: ['vision-config-files', getUser(), id, item?.version, base],
    enabled: admin && !!item,
    queryFn: async () => {
      const current = await manifest(id, item.version);
      const old = base ? await manifest(id, base) : { files: [] };
      const before = new Map(old.files.map((f) => [f.path, f]));
      const after = new Map(current.files.map((f) => [f.path, f]));
      return [...new Set([...after.keys(), ...before.keys()])]
        .map((path) => ({ path, from: before.get(path), to: after.get(path) }))
        .filter((row) => row.from?.hash !== row.to?.hash);
    },
  });
  const labels = {
    register: s('Thêm máy', 'Add station', '添加设备'),
    rotate: s('Cấp lại khóa', 'Rotate key', '重置密钥'),
    upload: s('Gửi bản chờ duyệt', 'Submit for review', '提交审核'),
    approve: s('Duyệt', 'Approve', '批准'),
    reject: s('Từ chối', 'Reject', '拒绝'),
    restore: s('Khôi phục', 'Restore', '恢复'),
    copy: s('Sao chép', 'Copy', '复制'),
  };
  function status(m: Station) {
    const r = m.report;
    if (!r) return <Tag>{s('Chưa kết nối', 'Not connected', '未连接')}</Tag>;
    if (Date.parse(data!.time) - Date.parse(r.time) > 120000) return <Tag>Offline</Tag>;
    if (r.state === 'blocked') return <Tag color="red">{s('Khóa Run', 'Run blocked', '运行已锁定')}</Tag>;
    if (r.state === 'changed') return <Tag color="orange">{s('Có thay đổi', 'Modified', '已更改')}</Tag>;
    if (!m.active) return <Tag color="gold">{s('Chưa duyệt', 'No approval', '未批准')}</Tag>;
    if (r.version !== m.active)
      return <Tag color="blue">{s('Chờ mở lại', 'Restart pending', '等待重启')}</Tag>;
    return <Tag color="success">{s('Đã đồng bộ', 'Synced', '已同步')}</Tag>;
  }
  function badge(h: Version) {
    if (h.version === selected.active) return <Tag color="blue">{s('Bản chuẩn', 'Active', '当前版本')}</Tag>;
    if (h.status === 'pending') return <Tag color="gold">{s('Chờ duyệt', 'Pending', '待审核')}</Tag>;
    if (h.status === 'rejected') return <Tag color="red">{s('Từ chối', 'Rejected', '已拒绝')}</Tag>;
    return <Tag color="green">{s('Đã duyệt', 'Approved', '已批准')}</Tag>;
  }
  function open(mode: NonNullable<typeof modal>) {
    setName('');
    setNote('');
    setFiles([]);
    setModal(mode);
  }
  async function perform(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      msg.error((error as Error).message);
    } finally {
      setBusy(false);
      setProgress(undefined);
    }
  }
  async function save() {
    if (!modal) return;
    let focus = id,
      v: number | undefined;
    if (modal === 'register' || modal === 'rotate') {
      focus = modal === 'register' ? name.trim() : id;
      const key = await request<{ id: string; token: string }>(
        modal === 'register' ? 'machines' : id + '/rotate',
        { id: focus },
      );
      setSecret(key);
      setFilter('');
    } else if (modal === 'upload') {
      setProgress(0);
      v = (await upload(id, files, note, setProgress)).version;
    } else {
      const result = await request<{ version: number }>(id + '/versions/' + item.version + '/' + modal, {
        active: selected.active,
        target: name,
      });
      v = result.version;
      if (modal === 'copy') {
        focus = name;
        setFilter('');
      }
    }
    setModal(undefined);
    setPick({ id: focus, v });
    msg.success(s('Đã cập nhật', 'Updated', '已更新') + ' · ' + focus + (v ? ' · V' + v : ''));
    await listing.refetch();
  }
  async function showDiff(path: string, from: Entry, to: Entry) {
    const value = await compare(id, base, item.version, from, to);
    setDiff({ path, value: value || s('Chỉ khác định dạng JSON.', 'Formatting only.', '仅格式不同。') });
  }
  const totalPending = all.reduce((n, m) => n + pending(m), 0);
  const invalid =
    modal === 'register'
      ? !/^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/.test(name.trim())
      : modal === 'copy'
        ? !name
        : modal === 'upload'
          ? !files.some((f) => /^config\//i.test(f.path)) || !note.trim()
          : false;
  return (
    <div className="vc-page">
      {holder}
      <div className="vc-heading">
        <div>
          <Typography.Text type="secondary">
            {all.length} {s('máy', 'stations', '台')} · {totalPending}{' '}
            {s('bản chờ duyệt', 'pending', '待审核')} · {time(data?.time)}
          </Typography.Text>
        </div>
        <Space wrap>
          <Button icon={<ReloadOutlined />} loading={listing.isFetching} onClick={() => listing.refetch()}>
            {s('Làm mới', 'Refresh', '刷新')}
          </Button>
          {admin && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => open('register')}>
              {labels.register}
            </Button>
          )}
        </Space>
      </div>
      {listing.error && <Alert showIcon type="error" title={listing.error.message} />}
      <Card
        size="small"
        title={s('Máy sản xuất', 'Stations', '生产设备')}
        extra={
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder={s('Tìm máy hoặc model', 'Station or model', '设备或型号')}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        }
      >
        <Table<Station>
          size="middle"
          rowKey="id"
          loading={listing.isLoading}
          dataSource={visible}
          scroll={{ x: 870 }}
          pagination={visible.length > 10 ? { pageSize: 10, showSizeChanger: false } : false}
          rowClassName={(m) => (m.id === id ? 'vc-current' : '')}
          onRow={(m) => ({ onClick: () => setPick({ id: m.id }), style: { cursor: 'pointer' } })}
          locale={{
            emptyText:
              admin && !all.length
                ? s(
                    'Thêm máy để nhận khóa kết nối VISION V3.',
                    'Add a station to obtain a VISION V3 key.',
                    '添加设备以获取连接密钥。',
                  )
                : s('Chưa có máy', 'No stations', '暂无设备'),
          }}
          columns={[
            {
              title: s('Máy', 'Station', '设备'),
              render: (_, m) => (
                <Button type="link" style={{ padding: 0 }} onClick={() => setPick({ id: m.id })}>
                  {m.id}
                </Button>
              ),
            },
            {
              title: 'Model',
              ellipsis: true,
              render: (_, m) => m.report?.model || summary(m)?.models.join(', ') || '—',
            },
            { title: s('Bản chuẩn', 'Approved', '当前版本'), render: (_, m) => <b>{version(m.active)}</b> },
            { title: s('Đang dùng', 'Installed', '已安装'), render: (_, m) => version(m.report?.version) },
            { title: s('Báo lần cuối', 'Last seen', '最后上报'), render: (_, m) => time(m.report?.time) },
            { title: s('Trạng thái', 'Status', '状态'), render: (_, m) => status(m) },
            { title: s('Chờ duyệt', 'Pending', '待审核'), align: 'center', render: (_, m) => pending(m) },
          ]}
        />
      </Card>
      {selected && (
        <div className="vc-panels">
          <Card
            size="small"
            title={id}
            extra={
              admin && (
                <Button type="text" size="small" icon={<KeyOutlined />} onClick={() => open('rotate')}>
                  {labels.rotate}
                </Button>
              )
            }
          >
            {admin && (
              <Button icon={<CloudUploadOutlined />} onClick={() => open('upload')} block type="primary">
                {labels.upload}
              </Button>
            )}
            <div className="vc-history">
              {selected.history.map((h) => (
                <button
                  type="button"
                  key={h.version}
                  aria-pressed={h === item}
                  onClick={() => setPick({ id, v: h.version })}
                >
                  <span>
                    {version(h.version)} {badge(h)}
                  </span>
                  <small>
                    {h.by} · {time(h.created)}
                  </small>
                  <small>{h.note || h.models.join(', ')}</small>
                </button>
              ))}
            </div>
          </Card>
          {!item ? (
            <Card>
              <Empty
                description={s(
                  'Chưa có phiên bản. Hãy gửi thư mục cấu hình từ web hoặc VISION V3.',
                  'Submit a folder from this page or VISION V3.',
                  '请从此页面或 VISION V3 提交配置。',
                )}
              />
            </Card>
          ) : (
            <Card
              size="small"
              title={
                version(item.version) +
                ' · ' +
                item.count +
                ' ' +
                s('tệp', 'files', '个文件') +
                ' · ' +
                size(item.bytes)
              }
              extra={badge(item)}
            >
              <Typography.Paragraph>
                {item.models.join(', ')} · {item.note}
              </Typography.Paragraph>
              {item.source && (
                <p>
                  {s('Nguồn', 'Source', '来源')} · {item.source}
                </p>
              )}
              {item.reviewer && (
                <p>
                  {s('Xử lý bởi', 'Reviewed by', '审核人')} {item.reviewer} · {time(item.reviewed)}
                </p>
              )}
              {admin && (
                <>
                  <Space wrap>
                    {item.status === 'pending' && (
                      <>
                        <Button
                          type="primary"
                          disabled={busy || details.isLoading || !!details.error}
                          onClick={() => open('approve')}
                        >
                          {labels.approve}
                        </Button>
                        <Button danger onClick={() => open('reject')}>
                          {labels.reject}
                        </Button>
                      </>
                    )}
                    {item.status === 'approved' && (
                      <>
                        {item.version !== selected.active && (
                          <Button onClick={() => open('restore')}>{labels.restore}</Button>
                        )}
                        <Button disabled={all.length < 2} onClick={() => open('copy')}>
                          {labels.copy}
                        </Button>
                      </>
                    )}
                    <Button
                      icon={<DownloadOutlined />}
                      disabled={busy}
                      onClick={() => perform(() => download(id, item.version, setProgress))}
                    >
                      {s('Tải ZIP', 'Download ZIP', '下载 ZIP')}
                    </Button>
                  </Space>
                  {progress !== undefined && !modal && <Progress percent={progress} />}
                  <div className="vc-base">
                    <span>{s('So sánh với', 'Compare with', '对比版本')}</span>
                    <Select
                      value={base}
                      style={{ minWidth: 150 }}
                      onChange={(b) => setPick({ id, v: item.version, base: b })}
                      options={[
                        { label: s('Tất cả tệp', 'All files', '全部文件'), value: 0 },
                        ...selected.history
                          .filter((h) => h !== item)
                          .map((h) => ({
                            label:
                              version(h.version) +
                              (h.version === selected.active ? ' · ' + s('chuẩn', 'active', '当前') : ''),
                            value: h.version,
                          })),
                      ]}
                    />
                  </div>
                  {details.error && <Alert type="error" title={details.error.message} />}
                  <Table
                    size="small"
                    rowKey="path"
                    loading={details.isFetching}
                    dataSource={details.data}
                    pagination={{ pageSize: 7, hideOnSinglePage: true, showSizeChanger: false }}
                    columns={[
                      { title: s('Tệp', 'File', '文件'), dataIndex: 'path', ellipsis: true },
                      {
                        title: s('Thay đổi', 'Change', '更改'),
                        width: 125,
                        render: (_, r) =>
                          !base ? (
                            size(r.to!.size)
                          ) : !r.from ? (
                            <Tag color="green">+ {size(r.to!.size)}</Tag>
                          ) : !r.to ? (
                            <Tag color="red">{s('Xóa', 'Removed', '删除')}</Tag>
                          ) : /\.json$/i.test(r.path) ? (
                            <Button
                              size="small"
                              disabled={busy}
                              onClick={() => perform(() => showDiff(r.path, r.from!, r.to!))}
                            >
                              {s('Xem sửa đổi', 'Details', '查看详情')}
                            </Button>
                          ) : (
                            <Tag color="blue">{s('Đã sửa', 'Changed', '已修改')}</Tag>
                          ),
                      },
                    ]}
                  />
                </>
              )}
            </Card>
          )}
        </div>
      )}
      <Modal
        open={!!modal}
        destroyOnHidden
        title={modal && labels[modal] + (modal === 'register' ? '' : ' · ' + id)}
        onCancel={() => {
          if (!busy) setModal(undefined);
        }}
        onOk={() => perform(save)}
        confirmLoading={busy}
        okText={modal && labels[modal]}
        cancelText={s('Hủy', 'Cancel', '取消')}
        okButtonProps={{ disabled: invalid }}
      >
        {modal === 'register' && (
          <>
            <p>
              {s(
                'Mã máy có tối đa 48 ký tự, dùng chữ không dấu, số, gạch ngang và gạch dưới.',
                'Use a station ID with up to 48 letters, digits, underscores or dashes.',
                '设备编号最多 48 位，使用字母、数字、下划线或短横线。',
              )}
            </p>
            <Input
              placeholder="CCD01"
              maxLength={48}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </>
        )}
        {modal === 'rotate' && (
          <Alert
            type="warning"
            showIcon
            title={s(
              'Khóa cũ sẽ mất hiệu lực. Cần cập nhật khóa mới tại máy.',
              'The old key will stop working. Update this station.',
              '旧密钥将失效，请更新设备。',
            )}
          />
        )}
        {modal === 'upload' && (
          <Space orientation="vertical" style={{ width: '100%' }}>
            <p>
              {s(
                'Chọn thư mục cha chứa đầy đủ',
                'Choose the parent folder containing',
                '选择包含以下全部数据的上级文件夹',
              )}{' '}
              config, AutoRun, ShapeModels, TemplateModels, SampleImages.
            </p>
            <input
              type="file"
              multiple
              disabled={busy}
              ref={(node) => {
                node?.setAttribute('webkitdirectory', '');
              }}
              onChange={(e) => setFiles(e.target.files ? recipeFiles(e.target.files) : [])}
            />
            <b>
              {files.length} {s('tệp', 'files', '个文件')} ·{' '}
              {size(files.reduce((n, f) => n + f.file.size, 0))}
            </b>
            <Input.TextArea
              disabled={busy}
              value={note}
              maxLength={240}
              placeholder={s('Mô tả thay đổi', 'Describe changes', '描述更改')}
              onChange={(e) => setNote(e.target.value)}
            />
            {progress !== undefined && <Progress percent={progress} />}
          </Space>
        )}
        {modal === 'copy' && (
          <>
            <p>
              {s(
                'Chọn máy đích. Bản sao sẽ chờ duyệt.',
                'Select the target. The copy requires approval.',
                '请选择目标设备，副本需要审核。',
              )}
            </p>
            <Select
              style={{ width: '100%' }}
              value={name || undefined}
              options={all.filter((m) => m.id !== id).map((m) => ({ value: m.id, label: m.id }))}
              onChange={setName}
            />
          </>
        )}
        {(modal === 'approve' || modal === 'restore') && (
          <Alert
            showIcon
            type="warning"
            title={version(selected?.active) + ' → ' + version(item?.version)}
            description={s(
              'Toàn bộ gói sẽ được áp dụng khi mở lại VISION. Các tệp ngoài gói thuộc nhóm đồng bộ sẽ chuyển vào bản sao lưu. Kiểm tra model và thông số thiết bị trước khi duyệt.',
              'The complete package applies on restart. Extra managed files move to backup. Check models and device settings before approval.',
              '重启后应用整个配置包。多余的受管文件将移入备份，请先检查型号和设备参数。',
            )}
          />
        )}
        {modal === 'reject' && (
          <p>
            {version(item?.version)} · {item?.note}
          </p>
        )}
      </Modal>
      <Modal
        open={!!secret}
        title={secret?.id}
        footer={null}
        onCancel={() => setSecret(undefined)}
        destroyOnHidden
      >
        <Alert
          showIcon
          type="warning"
          title={s(
            'Khóa máy chỉ hiển thị một lần. Lưu lại trước khi đóng.',
            'Save the station key now. It appears only once.',
            '密钥仅显示一次，请妥善保存。',
          )}
        />
        <Typography.Paragraph className="vc-key" copyable>
          {secret?.token}
        </Typography.Paragraph>
      </Modal>
      <Modal open={!!diff} title={diff?.path} width={780} footer={null} onCancel={() => setDiff(undefined)}>
        <pre className="vc-diff">{diff?.value}</pre>
      </Modal>
    </div>
  );
}
