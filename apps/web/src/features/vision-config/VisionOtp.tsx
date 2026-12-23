import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Form,
  Input,
  Modal,
  QRCode,
  Space,
  Switch,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  DeleteOutlined,
  EditOutlined,
  KeyOutlined,
  LockOutlined,
  QrcodeOutlined,
  ReloadOutlined,
  SearchOutlined,
  UnlockOutlined,
  UserAddOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { getUser } from '../../auth';
import { useI18n } from '../../i18n/useI18n';
import { request } from './configApi';

type Account = {
  id: string;
  name: string;
  card: string | null;
  initialPassword: boolean;
  otpExempt: boolean;
  suspended: boolean;
  status: 'pending' | 'active' | 'disabled' | 'locked';
  lockedUntil: number;
  revision: number;
  updated: string;
  by: string;
};
type Enrollment = { id: string; uri: string; expires: number; enrollment: string };
type Operation = 'create' | 'edit' | 'password' | 'qr';
const ref = ({ id, revision }: Account) => ({ id, revision });
export default function VisionOtp() {
  const { lang } = useI18n();
  const s = (vi: string, en: string, zh: string) => (lang === 'vi' ? vi : lang === 'zh' ? zh : en);
  const listing = useQuery({
    queryKey: ['vision-otp', getUser()],
    queryFn: () => request<Account[]>('otp/accounts'),
    retry: false,
    gcTime: 0,
    refetchInterval: 30000,
  });
  const [operation, setOperation] = useState<Operation>();
  const [account, setAccount] = useState<Account>();
  const [enrollment, setEnrollment] = useState<Enrollment>();
  const [name, setName] = useState('');
  const [card, setCard] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [editingPassword, setEditingPassword] = useState(false);
  const includePassword =
    operation === 'create' || operation === 'password' || (operation === 'edit' && editingPassword);
  const [initial, setInitial] = useState(false);
  const [otp, setOtp] = useState(true);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [modal, context] = Modal.useModal();
  const [msg, holder] = message.useMessage();
  const actions = {
    create: s('Thêm tài khoản', 'Add account', '添加账号'),
    delete: s('Xóa tài khoản', 'Delete account', '删除账号'),
    edit: s('Sửa tài khoản', 'Edit account', '编辑账号'),
    password: s('Đặt lại mật khẩu', 'Reset password', '重置密码'),
    qr: s('Cấp mã QR', 'Issue QR code', '签发二维码'),
    revoke: s('Thu hồi QR', 'Revoke QR', '撤销二维码'),
    lock: s('Khóa', 'Lock', '锁定'),
    unlock: s('Mở khóa', 'Unlock', '解锁'),
    disableOtp: s('Tắt OTP', 'Disable OTP', '关闭 OTP'),
  };
  const labels = {
    active: s('Hoạt động', 'Active', '正常'),
    pending: s('Chờ xác nhận', 'Pending', '待确认'),
    disabled: s('Cần cấp QR', 'Needs QR', '需签发二维码'),
    locked: s('Đã khóa', 'Locked', '已锁定'),
  };
  const saved = s('Đã lưu thay đổi', 'Changes saved', '已保存');
  const cancel = s('Hủy', 'Cancel', '取消');
  const activate = s('Kích hoạt', 'Activate', '激活');
  const userLabel = s('Tên hiển thị', 'Display name', '显示名称');
  const cardLabel = s('Mã thẻ', 'Card ID', '卡号');
  const save = s('Lưu', 'Save', '保存');
  const reset = () => {
    setOperation(undefined);
    setEditingPassword(false);
    setAccount(undefined);
    setEnrollment(undefined);
    setName('');
    setCard('');
    setPassword('');
    setRepeat('');
    setCode('');
    setError('');
  };
  function open(kind: Operation, item?: Account) {
    reset();
    setOperation(kind);
    setAccount(item);
    setName(item?.name ?? '');
    setCard(item?.card ?? '');
    setInitial(kind === 'create');
    setOtp(true);
  }
  const expired = s(
    'Mã QR đã hết hạn. Hãy cấp lại.',
    'QR expired. Issue a new code.',
    '二维码已过期，请重新签发。',
  );
  useEffect(() => {
    if (!enrollment) return;
    const timer = setTimeout(
      () => {
        reset();
        void msg.warning(expired);
      },
      Math.max(0, enrollment.expires - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [enrollment, expired, msg]);
  const notifyError = (e: unknown) => (e instanceof Error ? e.message : String(e));
  async function submit() {
    if (busy || !operation) return;
    const newPass = initial ? '1' : password;
    if (!enrollment && includePassword && !initial) {
      if (!password.trim()) return setError(s('Hãy nhập mật khẩu.', 'Enter a password.', '请输入密码。'));
      if (password !== repeat) return setError(s('Mật khẩu chưa khớp.', 'Passwords differ.', '密码不匹配。'));
    }
    setBusy(true);
    setError('');
    try {
      if (enrollment) {
        await request('otp/confirm', { id: enrollment.id, enrollment: enrollment.enrollment, code });
        reset();
        msg.success(
          s(
            'Đã kích hoạt. Dùng mã tiếp theo để đăng nhập VISION.',
            'Activated. Sign in with the next code.',
            '已激活，请使用下一组验证码登录。',
          ),
        );
      } else if (operation === 'create' || operation === 'qr') {
        const payload = account ? ref(account) : { create: true, otpExempt: !otp, password: newPass };
        const result = await request<Enrollment | { saved: true }>('otp/enroll', {
          ...payload,
          name: name.trim(),
          card: card.trim(),
        });
        setPassword('');
        setRepeat('');
        if ('uri' in result) setEnrollment(result);
        else {
          reset();
          msg.success({ key: 'vision-account-saved', content: saved });
        }
      } else if (account) {
        const payload =
          operation === 'edit'
            ? {
                name: name.trim(),
                card: card.trim() || undefined,
                ...(editingPassword ? { password: newPass } : {}),
              }
            : { password: newPass };
        await request('otp/manage', { ...ref(account), action: operation, ...payload });
        reset();
        msg.success({ key: 'vision-account-saved', content: saved });
      }
      await listing.refetch();
    } catch (e) {
      setError(notifyError(e));
      setCode('');
    } finally {
      setBusy(false);
    }
  }
  async function change(item: Account, action: 'lock' | 'unlock' | 'revoke' | 'disableOtp' | 'delete') {
    const details = {
      delete: s(
        'Mật khẩu và liên kết OTP sẽ bị xóa vĩnh viễn. Tài khoản sẽ không thể đăng nhập lại. Hãy đăng xuất các phiên đang mở trên máy trạm.',
        'This permanently removes the password and OTP link and blocks future sign-ins. Sign out active sessions at the stations.',
        '密码和验证器绑定将永久删除，该账号无法再次登录。请在工作站退出已有会话。',
      ),
      lock: s(
        'Chặn đăng nhập mới. Hãy đăng xuất các phiên đã mở trên máy trạm.',
        'Block new logins. Sign out existing sessions at each station.',
        '阻止新登录。请在工作站退出已有会话。',
      ),
      unlock: s(
        'Cho phép đăng nhập lại theo cài đặt OTP hiện tại.',
        'Restore access with the existing OTP policy.',
        '按当前 OTP 设置恢复登录。',
      ),
      revoke: s(
        'Mã cũ sẽ hết hiệu lực. Cần cấp QR mới để đăng nhập lại.',
        'A new QR code will be required to sign in.',
        '旧码将失效，需要重新签发二维码。',
      ),
      disableOtp: s(
        'Liên kết Google Authenticator sẽ bị xóa. Người biết mã thẻ và mật khẩu có thể đăng nhập ngay.',
        'Remove the Authenticator link and allow login with card and password alone.',
        '解绑验证器，仅需卡号和密码即可登录。',
      ),
    };
    if (
      !(await modal.confirm({
        title: actions[action] + ' · ' + item.name + (item.card ? ' (' + item.card + ')' : ''),
        autoFocusButton: action === 'delete' ? 'cancel' : 'ok',
        content: details[action],
        cancelText: cancel,
        okText: actions[action],
        okButtonProps: { danger: action !== 'unlock' },
      }))
    )
      return;
    try {
      await request(action === 'revoke' ? 'otp/revoke' : 'otp/manage', { ...ref(item), action });
      msg.success({
        key: 'vision-account-saved',
        content: action === 'delete' ? s('Đã xóa tài khoản', 'Account deleted', '账号已删除') : saved,
      });
    } catch (e) {
      msg.error(notifyError(e));
    } finally {
      await listing.refetch();
    }
  }
  const data = (listing.data ?? []).filter((a) =>
    (a.name + ' ' + (a.card ?? '')).toLowerCase().includes(search.trim().toLowerCase()),
  );
  const requiresCard =
    operation === 'create' || operation === 'qr' || (operation === 'edit' && !!account?.card);
  const button = enrollment
    ? activate
    : operation === 'qr' || (operation === 'create' && otp)
      ? actions.qr
      : operation === 'password'
        ? actions.password
        : save;
  return (
    <Card
      title={s('Tài khoản VISION', 'VISION accounts', 'VISION 账号')}
      extra={
        <Space>
          <Button
            icon={<ReloadOutlined />}
            aria-label={s('Làm mới', 'Refresh', '刷新')}
            onClick={() => listing.refetch()}
            loading={listing.isFetching}
          />
          <Button type="primary" icon={<UserAddOutlined />} onClick={() => open('create')}>
            {actions.create}
          </Button>
        </Space>
      }
    >
      {context}
      {holder}
      <Space wrap style={{ width: '100%', justifyContent: 'space-between', marginBottom: 16 }}>
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder={s('Tìm theo tên hoặc mã thẻ', 'Search by name or card', '搜索姓名或卡号')}
          style={{ width: 272 }}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Typography.Text type="secondary">
          {window.location.protocol !== 'https:' &&
            s(
              'HTTP không mã hóa mật khẩu và OTP. Chỉ dùng trong mạng nội bộ tin cậy.',
              'HTTP does not encrypt passwords or OTPs. Use only on a trusted LAN.',
              'HTTP 不加密密码和 OTP，仅限可信内网。',
            )}
        </Typography.Text>
      </Space>
      {listing.error && <Alert type="error" title={listing.error.message} showIcon />}
      <Table<Account>
        size="middle"
        rowKey="id"
        loading={listing.isLoading}
        dataSource={data}
        scroll={{ x: 1012 }}
        pagination={{ pageSize: 10, hideOnSinglePage: true }}
        columns={[
          {
            title: s('Người dùng', 'User', '用户'),
            dataIndex: 'name',
            onCell: () => ({ style: { overflowWrap: 'anywhere' } }),
            render: (_, a) => (
              <div>
                <Typography.Text strong>{a.name}</Typography.Text>
                <br />
                <Typography.Text type="secondary">
                  {a.card || s('Chưa có mã thẻ', 'Card unknown', '未绑定卡号')}
                </Typography.Text>
              </div>
            ),
          },
          {
            width: 124,
            title: s('Trạng thái', 'Status', '状态'),
            render: (_, a) =>
              a.lockedUntil > Date.now() && !a.suspended ? (
                <Tag color="orange">{s('Tạm khóa', 'Temporary lock', '暂时锁定')}</Tag>
              ) : (
                <Tag color={a.status === 'active' ? 'green' : a.status === 'locked' ? 'red' : 'gold'}>
                  {labels[a.status]}
                </Tag>
              ),
          },
          {
            width: 112,
            title: s('Mật khẩu', 'Password', '密码'),
            render: (_, a) => (
              <Typography.Text type={a.initialPassword ? 'warning' : 'secondary'}>
                {a.initialPassword ? s('Mặc định', 'Default', '默认') : s('Đã đặt', 'Set', '已设置')}
              </Typography.Text>
            ),
          },
          {
            title: 'OTP',
            width: 154,
            render: (_, a) => (
              <Space>
                <Switch
                  size="small"
                  aria-label={'OTP ' + a.name}
                  checked={!a.otpExempt}
                  disabled={a.suspended}
                  onChange={(checked) => (checked ? open('qr', a) : change(a, 'disableOtp'))}
                />
                {!a.otpExempt &&
                  !a.suspended &&
                  (a.status === 'active' ? (
                    <Button size="small" type="link" danger onClick={() => change(a, 'revoke')}>
                      {actions.revoke}
                    </Button>
                  ) : (
                    <Button size="small" type="link" icon={<QrcodeOutlined />} onClick={() => open('qr', a)}>
                      {actions.qr}
                    </Button>
                  ))}
              </Space>
            ),
          },
          {
            width: 142,
            title: s('Cập nhật', 'Updated', '更新时间'),
            render: (_, a) => (
              <div>
                {dayjs(a.updated).format('DD/MM/YY HH:mm')}
                <br />
                <Typography.Text type="secondary">{a.by}</Typography.Text>
              </div>
            ),
          },
          {
            title: s('Thao tác', 'Actions', '操作'),
            align: 'right',
            fixed: 'right',
            width: 320,
            render: (_, a) => (
              <Space size={5}>
                <Button
                  icon={<EditOutlined />}
                  title={actions.edit}
                  aria-label={actions.edit}
                  onClick={() => open('edit', a)}
                />
                <Button icon={<KeyOutlined />} title={actions.password} onClick={() => open('password', a)}>
                  {s('Đặt lại', 'Reset', '重置')}
                </Button>
                <Button
                  icon={a.suspended ? <UnlockOutlined /> : <LockOutlined />}
                  danger={!a.suspended}
                  onClick={() => change(a, a.suspended ? 'unlock' : 'lock')}
                >
                  {a.suspended ? actions.unlock : actions.lock}
                </Button>
                <Button
                  danger
                  icon={<DeleteOutlined />}
                  title={actions.delete}
                  aria-label={actions.delete}
                  onClick={() => change(a, 'delete')}
                />
              </Space>
            ),
          },
        ]}
      />
      <Modal
        open={!!operation}
        title={enrollment ? name + ' · Google Authenticator' : operation ? actions[operation] : ''}
        onCancel={() => {
          if (!busy) reset();
        }}
        closable={!busy}
        footer={null}
        centered
        width={450}
        styles={{ body: { maxHeight: '75vh', overflowY: 'auto', paddingRight: 6 } }}
        destroyOnHidden
      >
        <Form layout="vertical" onFinish={submit} autoComplete="off">
          {enrollment ? (
            <>
              <Typography.Paragraph>
                {s(
                  'Quét mã bằng Google Authenticator trong 5 phút. Chỉ cho chủ tài khoản xem QR.',
                  'Scan in Google Authenticator within five minutes. Keep the QR private.',
                  '请在五分钟内使用 Google Authenticator 扫码，请勿分享。',
                )}
              </Typography.Paragraph>
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 16 }}>
                <QRCode value={enrollment.uri} size={218} bgColor="#fff" color="#111" />
              </div>
              <Form.Item label={s('Mã xác nhận 6 số', '6-digit code', '6 位验证码')}>
                <Input
                  autoFocus
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                />
              </Form.Item>
            </>
          ) : (
            <>
              {account && operation !== 'edit' && (
                <Typography.Paragraph type="secondary">
                  {account.name} {account.card && ' · ' + account.card}
                </Typography.Paragraph>
              )}
              {(operation === 'create' || operation === 'edit') && (
                <Form.Item label={userLabel}>
                  <Input autoFocus value={name} maxLength={64} onChange={(e) => setName(e.target.value)} />
                </Form.Item>
              )}
              {(operation === 'create' || operation === 'edit' || (operation === 'qr' && !account?.card)) && (
                <Form.Item
                  label={cardLabel}
                  extra={
                    account && !account.card
                      ? s(
                          'Tài khoản cũ. Nhập mã thẻ hiện tại để liên kết hoặc đợi người dùng đăng nhập.',
                          'Enter the original card or wait for the next login.',
                          '请填写原卡号或等待用户下次登录。',
                        )
                      : operation === 'edit'
                        ? s(
                            'Đổi mã thẻ vẫn giữ liên kết OTP.',
                            'Changing the card keeps the OTP link.',
                            '换卡会保留 OTP 绑定。',
                          )
                        : undefined
                  }
                >
                  <Input
                    maxLength={48}
                    value={card}
                    onChange={(e) => setCard(e.target.value.toUpperCase())}
                    placeholder={s('Chữ cái và số', 'Letters and numbers', '字母和数字')}
                  />
                </Form.Item>
              )}
              {operation === 'qr' && (
                <Typography.Paragraph>
                  {s(
                    'Sau khi cấp QR, tài khoản chỉ đăng nhập được khi chủ thẻ xác nhận mã trên điện thoại.',
                    'New sign-ins require confirmation after issuing the QR code.',
                    '签发二维码后，请先验证手机验证码再登录。',
                  )}
                </Typography.Paragraph>
              )}
              {operation === 'create' && (
                <Form.Item label="Google Authenticator">
                  <Space>
                    <Switch checked={otp} onChange={setOtp} />
                    {otp
                      ? s('Bật OTP', 'OTP enabled', '启用 OTP')
                      : s('Chỉ dùng mã thẻ và mật khẩu', 'Card and password only', '仅卡号及密码')}
                  </Space>
                </Form.Item>
              )}
              {operation === 'edit' && account && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    marginBottom: 16,
                  }}
                >
                  <div>
                    <Typography.Text strong>
                      {s('Mật khẩu đang dùng', 'Current password', '当前密码')}
                    </Typography.Text>
                    <br />
                    <Typography.Text type={account.initialPassword ? 'warning' : 'secondary'}>
                      {account.initialPassword
                        ? s('Mặc định (1)', 'Default (1)', '默认 (1)')
                        : s('Đã đặt · Không thể xem lại', 'Set · Cannot be displayed', '已设置 · 无法查看')}
                    </Typography.Text>
                  </div>
                  <Checkbox
                    checked={editingPassword}
                    onChange={(e) => {
                      setEditingPassword(e.target.checked);
                      setInitial(false);
                      setPassword('');
                      setRepeat('');
                      setError('');
                    }}
                  >
                    {s('Đổi mật khẩu', 'Change password', '修改密码')}
                  </Checkbox>
                </div>
              )}
              {includePassword && (
                <>
                  <Form.Item>
                    <Checkbox
                      checked={initial}
                      onChange={(e) => {
                        setInitial(e.target.checked);
                        setPassword('');
                        setRepeat('');
                      }}
                    >
                      {s('Dùng mật khẩu mặc định (1)', 'Use default password (1)', '使用默认密码 (1)')}
                    </Checkbox>
                  </Form.Item>
                  {!initial ? (
                    <>
                      <Form.Item label={s('Mật khẩu mới', 'New password', '新密码')}>
                        <Input.Password
                          autoComplete="new-password"
                          maxLength={256}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                        />
                      </Form.Item>
                      <Form.Item label={s('Nhập lại mật khẩu', 'Confirm password', '确认密码')}>
                        <Input.Password
                          autoComplete="new-password"
                          maxLength={256}
                          value={repeat}
                          onChange={(e) => setRepeat(e.target.value)}
                        />
                      </Form.Item>
                    </>
                  ) : (
                    (operation === 'create' ? !otp : account?.otpExempt) && (
                      <Alert
                        type="warning"
                        showIcon
                        style={{ marginBottom: 16 }}
                        title={s(
                          'Khi tắt OTP, hãy đặt mật khẩu riêng cho người dùng.',
                          'Use a unique password when OTP is off.',
                          '关闭 OTP 后请设置独立密码。',
                        )}
                      />
                    )
                  )}
                </>
              )}
            </>
          )}
          {error && <Alert showIcon type="error" title={error} style={{ marginBottom: 12 }} />}
          <Space style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button disabled={busy} onClick={reset}>
              {cancel}
            </Button>
            <Button
              type="primary"
              htmlType="submit"
              loading={busy}
              disabled={enrollment ? code.length !== 6 : !name.trim() || (requiresCard && !card.trim())}
            >
              {button}
            </Button>
          </Space>
        </Form>
      </Modal>
    </Card>
  );
}
