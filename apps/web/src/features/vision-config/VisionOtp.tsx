import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Card,
  Form,
  Input,
  Modal,
  QRCode,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import { QrcodeOutlined, ReloadOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { getUser } from '../../auth';
import { useI18n } from '../../i18n/useI18n';
import { request } from './configApi';

type Account = {
  id: string;
  name: string;
  status: 'pending' | 'active' | 'disabled';
  revision: number;
  updated: string;
  by: string;
};
type Enrollment = { id: string; uri: string; expires: number; enrollment: string };
export default function VisionOtp() {
  const { lang } = useI18n();
  const s = (vi: string, en: string, zh: string) => (lang === 'vi' ? vi : lang === 'zh' ? zh : en);
  const secure = window.location.protocol === 'https:';
  const listing = useQuery({
    queryKey: ['vision-otp', getUser()],
    queryFn: () => request<Account[]>('otp/accounts'),
    enabled: secure,
    retry: false,
    gcTime: 0,
    refetchInterval: 30000,
  });
  const [open, setOpen] = useState(false);
  const [enrollment, setEnrollment] = useState<Enrollment>();
  const [name, setName] = useState('');
  const [card, setCard] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [modal, context] = Modal.useModal();
  const [msg, holder] = message.useMessage();
  const issue = s('Cấp mã QR', 'Issue QR code', '签发二维码');
  const revoke = s('Thu hồi', 'Revoke', '撤销');
  const activate = s('Kích hoạt', 'Activate', '激活');
  const labels = {
    active: s('Đã kích hoạt', 'Active', '已启用'),
    pending: s('Chờ xác nhận', 'Pending', '待确认'),
    disabled: s('Chưa kích hoạt', 'Inactive', '未启用'),
  };
  const reset = () => {
    setOpen(false);
    setEnrollment(undefined);
    setName('');
    setCard('');
    setCode('');
    setError('');
  };
  const expiredMessage = s(
    'QR đã hết hạn. Hãy cấp lại.',
    'QR expired. Issue a new code.',
    '二维码已过期，请重新签发。',
  );
  useEffect(() => {
    if (!enrollment) return;
    const timer = setTimeout(
      () => {
        reset();
        void msg.warning(expiredMessage);
      },
      Math.max(0, enrollment.expires - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [enrollment, msg, expiredMessage]);
  if (!secure)
    return (
      <Alert
        type="warning"
        showIcon
        title={s('Quản lý OTP cần HTTPS', 'OTP management requires HTTPS', 'OTP 管理需要 HTTPS')}
        description={
          <a href="https://DESKTOP-TMLMDV6:5443/vision-config">
            {s(
              'Mở AT MES qua HTTPS và đăng nhập lại',
              'Open AT MES over HTTPS and sign in again',
              '通过 HTTPS 打开 AT MES 并重新登录',
            )}
          </a>
        }
      />
    );
  async function submit() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (!enrollment) {
        const result = await request<Enrollment>('otp/enroll', { name: name.trim(), card: card.trim() });
        setCard('');
        setEnrollment(result);
      } else {
        await request('otp/confirm', { id: enrollment.id, enrollment: enrollment.enrollment, code });
        reset();
        msg.success(
          s(
            'Đã kích hoạt. Dùng mã tiếp theo để đăng nhập VISION.',
            'Activated. Use the next code to sign in.',
            '已激活，请使用下一组验证码登录。',
          ),
        );
      }
      await listing.refetch();
    } catch (e) {
      setError((e as Error).message);
      setCode('');
    } finally {
      setBusy(false);
    }
  }
  async function disable(account: Account) {
    if (
      !(await modal.confirm({
        title: revoke + ' · ' + account.name,
        okText: revoke,
        okButtonProps: { danger: true },
        cancelText: s('Hủy', 'Cancel', '取消'),
        content: s(
          'Điện thoại cũ sẽ không thể đăng nhập mới trên các máy VISION. Cần cấp QR mới để đăng nhập lại.',
          'Future sign-ins will require a new QR code on all VISION stations.',
          '所有设备下次登录需要新的二维码。',
        ),
      }))
    )
      return;
    try {
      await request('otp/revoke', { id: account.id, revision: account.revision });
      msg.success(s('Đã thu hồi OTP', 'OTP revoked', '已撤销 OTP'));
    } catch (e) {
      msg.error((e as Error).message);
    } finally {
      await listing.refetch();
    }
  }
  return (
    <Card
      title="Google Authenticator · VISION V3"
      extra={
        <Space wrap>
          <Button
            icon={<ReloadOutlined />}
            aria-label={s('Làm mới', 'Refresh', '刷新')}
            onClick={() => listing.refetch()}
            loading={listing.isFetching}
          />
          <Button type="primary" icon={<QrcodeOutlined />} onClick={() => setOpen(true)}>
            {issue}
          </Button>
        </Space>
      }
    >
      {context}
      {holder}
      <Typography.Paragraph type="secondary">
        {s(
          'Mỗi người quét một mã QR để dùng trên tất cả máy VISION. Khi đổi điện thoại, thu hồi mã cũ rồi cấp lại cho cùng thẻ.',
          'One QR per person for all VISION stations. Revoke before replacing a phone.',
          '每人一个二维码，适用于所有 VISION 设备。换手机时请先撤销。',
        )}
      </Typography.Paragraph>
      {listing.error && <Alert showIcon type="error" title={listing.error.message} />}
      <Table<Account>
        rowKey="id"
        loading={listing.isLoading}
        dataSource={listing.data ?? []}
        scroll={{ x: 680 }}
        columns={[
          { title: s('Người dùng', 'User', '用户'), dataIndex: 'name' },
          {
            title: s('Trạng thái', 'Status', '状态'),
            render: (_, item) => (
              <Tag
                color={item.status === 'active' ? 'green' : item.status === 'pending' ? 'gold' : 'default'}
              >
                {labels[item.status]}
              </Tag>
            ),
          },
          { title: s('Quản trị viên', 'Admin', '管理员'), dataIndex: 'by' },
          {
            title: s('Cập nhật', 'Updated', '更新时间'),
            render: (_, item) => dayjs(item.updated).format('DD/MM/YYYY HH:mm'),
          },
          {
            title: s('Thao tác', 'Actions', '操作'),
            align: 'right',
            render: (_, item) => (
              <Button danger disabled={item.status === 'disabled'} onClick={() => disable(item)}>
                {revoke}
              </Button>
            ),
          },
        ]}
      />
      <Modal
        title={enrollment ? name + ' · Google Authenticator' : issue}
        open={open}
        onCancel={() => {
          if (!busy) reset();
        }}
        closable={!busy}
        footer={null}
        width={430}
        destroyOnHidden
      >
        <Form layout="vertical" onFinish={submit} autoComplete="off">
          {!enrollment ? (
            <>
              <Form.Item label={s('Tên người dùng trên điện thoại', 'Name on phone', '手机显示名称')}>
                <Input autoFocus maxLength={64} value={name} onChange={(e) => setName(e.target.value)} />
              </Form.Item>
              <Form.Item label={s('Mã thẻ đang dùng trong VISION', 'Existing VISION card', 'VISION 卡号')}>
                <Input
                  type="password"
                  autoComplete="new-password"
                  maxLength={48}
                  value={card}
                  onChange={(e) => setCard(e.target.value)}
                />
              </Form.Item>
              <Typography.Paragraph type="secondary">
                {s(
                  'Kiểm tra đúng người và đúng mã thẻ trước khi cấp. Chỉ cho chủ thẻ xem mã QR.',
                  'Check the card and its owner. Only the cardholder should scan this QR.',
                  '请核对身份及卡号，仅限持卡人扫码。',
                )}
              </Typography.Paragraph>
            </>
          ) : (
            <>
              <Typography.Paragraph>
                {s(
                  'Mở Google Authenticator, nhấn + rồi quét mã QR trong 5 phút. Không chia sẻ ảnh mã này.',
                  'In Google Authenticator tap + and scan within 5 minutes. Keep the QR private.',
                  '在 Google Authenticator 点击 +，5 分钟内扫码。请勿分享。',
                )}
              </Typography.Paragraph>
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 18 }}>
                <QRCode value={enrollment.uri} size={228} bgColor="#fff" color="#111" />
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
          )}
          {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
          <Button
            type="primary"
            block
            htmlType="submit"
            loading={busy}
            disabled={enrollment ? code.length !== 6 : !card.trim() || !name.trim()}
          >
            {enrollment ? activate : issue}
          </Button>
        </Form>
      </Modal>
    </Card>
  );
}
