import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DeleteOutlined, DownloadOutlined, InboxOutlined } from '@ant-design/icons';
import { Button, Card, Input, Popconfirm, Space, Table, Typography, Upload, message } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { API_BASE } from '../../config';
import { useI18n } from '../../i18n/useI18n';
import { apiFetch, getToken } from '../../auth';

interface FileItem {
  id: string;
  originalName: string;
  mimeType: string | null;
  size: number;
  description: string | null;
  createdAt: string;
}

const API = `${API_BASE}/files`;
const MAX_MB = 50;

const formatSize = (b: number) =>
  b < 1024 ? `${b} B` : b < 1024 ** 2 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1024 ** 2).toFixed(1)} MB`;

export default function FilesPage() {
  const qc = useQueryClient();
  const { t } = useI18n();
  const [keyword, setKeyword] = useState('');
  const [description, setDescription] = useState('');

  const { data = [], isFetching, error } = useQuery({
    queryKey: ['files', keyword],
    queryFn: async (): Promise<FileItem[]> => {
      const res = await apiFetch(`${API}?keyword=${encodeURIComponent(keyword)}`);
      if (!res.ok) throw new Error(t('files.loadError'));
      return res.json();
    },
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiFetch(`${API}/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(t('files.deleteError'));
    },
    onSuccess: () => {
      message.success(t('files.deleted'));
      qc.invalidateQueries({ queryKey: ['files'] });
    },
    onError: (e) => message.error((e as Error).message),
  });
  const download = async (id: string, name: string) => {
  const res = await apiFetch(`${API}/${id}/download`);
  if (!res.ok) return message.error(t('files.loadError'));
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
};

  return (
    <div>
      <Typography.Title level={3}>{t('files.title')}</Typography.Title>

      <Card size="small" style={{ marginBottom: 16 }}>
        <Input
          allowClear
          style={{ width: 360, marginBottom: 12 }}
          placeholder={t('files.notePlaceholder')}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <Upload.Dragger
          name="file"
          multiple
          headers={{ Authorization: `Bearer ${getToken() ?? ''}` }}
          action={`${API}/upload`}
          data={() => ({ description })}
          showUploadList={false}
          beforeUpload={(f) => {
            if (f.size / 1024 / 1024 > MAX_MB) {
              message.error(`${f.name} ${t('files.tooBig', { max: MAX_MB })}`);
              return Upload.LIST_IGNORE;
            }
            return true;
          }}
          onChange={(info) => {
            if (info.file.status === 'done') {
              message.success(`${t('files.uploaded')}: ${info.file.name}`);
              qc.invalidateQueries({ queryKey: ['files'] });
            } else if (info.file.status === 'error') {
              message.error(`${info.file.name}: ${t('files.uploadFailed')}`);
            }
          }}
        >
          <p className="ant-upload-drag-icon"><InboxOutlined /></p>
          <p className="ant-upload-text">{t('files.dragText')}</p>
          <p className="ant-upload-hint">{t('files.dragHint', { max: MAX_MB })}</p>
        </Upload.Dragger>
      </Card>

      {error && <Typography.Text type="danger">{(error as Error).message}</Typography.Text>}

      <Card
        title={`${t('files.listTitle')} (${data.length})`}
        extra={
          <Input.Search
            allowClear
            placeholder={t('files.searchPlaceholder')}
            style={{ width: 240 }}
            onSearch={setKeyword}
          />
        }
      >
        <Table
          rowKey="id"
          loading={isFetching}
          dataSource={data}
          pagination={{ pageSize: 10 }}
          columns={[
            { title: t('files.colName'), dataIndex: 'originalName' },
            { title: t('files.colNote'), dataIndex: 'description' },
            { title: t('files.colSize'), dataIndex: 'size', render: formatSize, width: 110 },
            {
              title: t('files.colDate'),
              dataIndex: 'createdAt',
              render: (v: string) => dayjs(v).format('DD/MM/YYYY HH:mm'),
              width: 150,
            },
            {
              title: '',
              width: 190,
              render: (_, r) => (
                <Space>
                  <Button size="small" icon={<DownloadOutlined />} onClick={() => download(r.id, r.originalName)}>
  {t('files.download')}
</Button>
                  <Popconfirm
                    title={t('files.confirmDelete')}
                    okText={t('files.ok')}
                    cancelText={t('files.cancel')}
                    onConfirm={() => remove.mutate(r.id)}
                  >
                    <Button size="small" danger icon={<DeleteOutlined />} />
                  </Popconfirm>
                </Space>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
}