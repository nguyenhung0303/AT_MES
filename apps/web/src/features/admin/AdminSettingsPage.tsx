import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { Alert, AutoComplete, Button, Card, Form, Input, Modal, Popconfirm, Space, Table, Typography, message } from 'antd';
import { useState } from 'react';
import { apiFetch } from '../../auth';
import { API_BASE } from '../../config';
import { useI18n } from '../../i18n/useI18n';
import { fetchProducts } from '../vision/ccdApi';

interface ProductModelMapping {
  id: string;
  matchText: string;
  productName: string;
}

interface MappingForm {
  matchText: string;
  productName: string;
}

interface StationMapping {
  id: string;
  matchText: string;
  stationName: string;
}

interface StationMappingForm {
  matchText: string;
  stationName: string;
}

interface ModelOverride {
  id: string;
  model: string;
  productName: string | null;
  stationName: string | null;
}

interface ModelOverrideForm {
  model: string;
  productName?: string;
  stationName?: string;
}

const API = `${API_BASE}/admin/product-mappings`;
const STATION_API = `${API_BASE}/admin/station-mappings`;
const OVERRIDE_API = `${API_BASE}/admin/model-overrides`;

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(url, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = body as { message?: string };
    throw new Error(error.message || 'Thao tác thất bại');
  }
  return body as T;
}

export default function AdminSettingsPage() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [messageApi, messageContextHolder] = message.useMessage();
  const [form] = Form.useForm<MappingForm>();
  const [editing, setEditing] = useState<ProductModelMapping | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [stationForm] = Form.useForm<StationMappingForm>();
  const [editingStation, setEditingStation] = useState<StationMapping | null>(null);
  const [stationModalOpen, setStationModalOpen] = useState(false);
  const [overrideForm] = Form.useForm<ModelOverrideForm>();
  const [editingOverride, setEditingOverride] = useState<ModelOverride | null>(null);
  const [overrideModalOpen, setOverrideModalOpen] = useState(false);

  const { data = [], isLoading, error } = useQuery({
    queryKey: ['ccd-product-mappings'],
    queryFn: () => request<ProductModelMapping[]>(API),
  });
  const {
    data: stationData = [],
    isLoading: stationLoading,
    error: stationError,
  } = useQuery({
    queryKey: ['ccd-station-mappings'],
    queryFn: () => request<StationMapping[]>(STATION_API),
  });
  const {
    data: overrideData = [],
    isLoading: overrideLoading,
    error: overrideError,
  } = useQuery({
    queryKey: ['ccd-model-overrides'],
    queryFn: () => request<ModelOverride[]>(OVERRIDE_API),
  });
  const {
    data: availableModels = [],
    error: availableModelsError,
  } = useQuery({
    queryKey: ['ccd-model-options'],
    queryFn: fetchProducts,
  });
  const productNameOptions = [...new Set([
    ...data.map((mapping) => mapping.productName),
    ...overrideData.map((mapping) => mapping.productName),
  ].filter((name): name is string => !!name?.trim()))].map((value) => ({ value }));
  const stationNameOptions = [...new Set([
    ...stationData.map((mapping) => mapping.stationName),
    ...overrideData.map((mapping) => mapping.stationName),
  ].filter((name): name is string => !!name?.trim()))].map((value) => ({ value }));

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    setModalOpen(true);
  };

  const openEdit = (mapping: ProductModelMapping) => {
    setEditing(mapping);
    form.setFieldsValue({ matchText: mapping.matchText, productName: mapping.productName });
    setModalOpen(true);
  };

  const save = async () => {
    let values: MappingForm;
    try {
      values = await form.validateFields();
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'errorFields' in error) return;
      messageApi.error(error instanceof Error ? error.message : t('admin.mappingSaveError'));
      return;
    }

    try {
      const result = await request<ProductModelMapping>(editing ? `${API}/${editing.id}` : API, {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      if (!result.id) throw new Error(t('admin.mappingSaveError'));
      messageApi.success(t(editing ? 'admin.mappingUpdated' : 'admin.mappingAdded'));
      setModalOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['ccd-product-mappings'] });
    } catch (error) {
      if (error instanceof Error) messageApi.error(error.message);
    }
  };

  const remove = async (id: string) => {
    try {
      await request<{ deleted: boolean }>(`${API}/${id}`, { method: 'DELETE' });
      messageApi.success(t('admin.mappingDeleted'));
      await queryClient.invalidateQueries({ queryKey: ['ccd-product-mappings'] });
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : t('admin.mappingDeleteError'));
    }
  };

  const openStationCreate = () => {
    setEditingStation(null);
    stationForm.resetFields();
    setStationModalOpen(true);
  };

  const openStationEdit = (mapping: StationMapping) => {
    setEditingStation(mapping);
    stationForm.setFieldsValue({ matchText: mapping.matchText, stationName: mapping.stationName });
    setStationModalOpen(true);
  };

  const saveStation = async () => {
    let values: StationMappingForm;
    try {
      values = await stationForm.validateFields();
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'errorFields' in error) return;
      messageApi.error(error instanceof Error ? error.message : t('admin.mappingSaveError'));
      return;
    }

    try {
      const result = await request<StationMapping>(
        editingStation ? `${STATION_API}/${editingStation.id}` : STATION_API,
        {
          method: editingStation ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        },
      );
      if (!result.id) throw new Error(t('admin.mappingSaveError'));
      messageApi.success(t(editingStation ? 'admin.mappingUpdated' : 'admin.mappingAdded'));
      setStationModalOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['ccd-station-mappings'] });
    } catch (error) {
      if (error instanceof Error) messageApi.error(error.message);
    }
  };

  const removeStation = async (id: string) => {
    try {
      await request<{ deleted: boolean }>(`${STATION_API}/${id}`, { method: 'DELETE' });
      messageApi.success(t('admin.mappingDeleted'));
      await queryClient.invalidateQueries({ queryKey: ['ccd-station-mappings'] });
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : t('admin.mappingDeleteError'));
    }
  };

  const openOverrideCreate = () => {
    setEditingOverride(null);
    overrideForm.resetFields();
    setOverrideModalOpen(true);
  };

  const openOverrideEdit = (mapping: ModelOverride) => {
    setEditingOverride(mapping);
    overrideForm.setFieldsValue({
      model: mapping.model,
      productName: mapping.productName ?? '',
      stationName: mapping.stationName ?? '',
    });
    setOverrideModalOpen(true);
  };

  const saveOverride = async () => {
    let values: ModelOverrideForm;
    try {
      values = await overrideForm.validateFields();
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'errorFields' in error) return;
      messageApi.error(error instanceof Error ? error.message : t('admin.overrideSaveError'));
      return;
    }

    if (!values.productName?.trim() && !values.stationName?.trim()) {
      messageApi.error(t('admin.overrideValueRequired'));
      return;
    }

    try {
      const result = await request<ModelOverride>(
        editingOverride ? `${OVERRIDE_API}/${editingOverride.id}` : OVERRIDE_API,
        {
          method: editingOverride ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
        },
      );
      if (!result.id) throw new Error(t('admin.overrideSaveError'));
      messageApi.success(t(editingOverride ? 'admin.mappingUpdated' : 'admin.mappingAdded'));
      setOverrideModalOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['ccd-model-overrides'] });
    } catch (error) {
      if (error instanceof Error) messageApi.error(error.message);
    }
  };

  const removeOverride = async (id: string) => {
    try {
      await request<{ deleted: boolean }>(`${OVERRIDE_API}/${id}`, { method: 'DELETE' });
      messageApi.success(t('admin.mappingDeleted'));
      await queryClient.invalidateQueries({ queryKey: ['ccd-model-overrides'] });
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : t('admin.mappingDeleteError'));
    }
  };

  return (
    <div>
      {messageContextHolder}
      <Typography.Title level={3}>{t('admin.settings')}</Typography.Title>
      <Card
        title={t('admin.productMappingTitle')}
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            {t('admin.mappingAdd')}
          </Button>
        }
      >
        <Typography.Paragraph type="secondary">
          {t('admin.productMappingDescription')}
        </Typography.Paragraph>
        {error && <Alert type="error" showIcon message={(error as Error).message} style={{ marginBottom: 16 }} />}
        <Table<ProductModelMapping>
          rowKey="id"
          loading={isLoading}
          dataSource={data}
          pagination={false}
          columns={[
            { title: t('admin.matchText'), dataIndex: 'matchText' },
            { title: t('stats.product'), dataIndex: 'productName' },
            {
              title: t('admin.actions'),
              key: 'actions',
              render: (_, mapping) => (
                <Space>
                  <Button icon={<EditOutlined />} aria-label={t('admin.mappingEdit')} onClick={() => openEdit(mapping)} />
                  <Popconfirm
                    title={t('admin.mappingDeleteConfirm')}
                    okText={t('files.ok')}
                    cancelText={t('files.cancel')}
                    okButtonProps={{ danger: true }}
                    onConfirm={() => remove(mapping.id)}
                  >
                    <Button danger icon={<DeleteOutlined />} aria-label={t('admin.mappingDelete')} />
                  </Popconfirm>
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        title={t(editing ? 'admin.mappingEdit' : 'admin.mappingAdd')}
        open={modalOpen}
        onOk={save}
        onCancel={() => setModalOpen(false)}
        okText={t('admin.mappingSave')}
        cancelText={t('files.cancel')}
        destroyOnHidden
      >
        <Form form={form} layout="vertical">
          <Form.Item
            name="matchText"
            label={t('admin.matchText')}
            rules={[{ required: true, whitespace: true, message: t('admin.matchRequired') }, { max: 100 }]}
          >
            <Input maxLength={100} />
          </Form.Item>
          <Form.Item
            name="productName"
            label={t('stats.product')}
            rules={[{ required: true, whitespace: true, message: t('admin.productNameRequired') }, { max: 100 }]}
          >
            <Input maxLength={100} />
          </Form.Item>
        </Form>
      </Modal>

      <Card
        title={t('admin.stationMappingTitle')}
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={openStationCreate}>
            {t('admin.mappingAdd')}
          </Button>
        }
        style={{ marginTop: 16 }}
      >
        <Typography.Paragraph type="secondary">
          {t('admin.stationMappingDescription')}
        </Typography.Paragraph>
        {stationError && (
          <Alert type="error" showIcon message={(stationError as Error).message} style={{ marginBottom: 16 }} />
        )}
        <Table<StationMapping>
          rowKey="id"
          loading={stationLoading}
          dataSource={stationData}
          pagination={false}
          columns={[
            { title: t('admin.matchText'), dataIndex: 'matchText' },
            { title: t('admin.stationName'), dataIndex: 'stationName' },
            {
              title: t('admin.actions'),
              key: 'actions',
              render: (_, mapping) => (
                <Space>
                  <Button
                    icon={<EditOutlined />}
                    aria-label={t('admin.mappingEdit')}
                    onClick={() => openStationEdit(mapping)}
                  />
                  <Popconfirm
                    title={t('admin.mappingDeleteConfirm')}
                    okText={t('files.ok')}
                    cancelText={t('files.cancel')}
                    okButtonProps={{ danger: true }}
                    onConfirm={() => removeStation(mapping.id)}
                  >
                    <Button danger icon={<DeleteOutlined />} aria-label={t('admin.mappingDelete')} />
                  </Popconfirm>
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        title={t(editingStation ? 'admin.mappingEdit' : 'admin.mappingAdd')}
        open={stationModalOpen}
        onOk={saveStation}
        onCancel={() => setStationModalOpen(false)}
        okText={t('admin.mappingSave')}
        cancelText={t('files.cancel')}
        destroyOnHidden
      >
        <Form form={stationForm} layout="vertical">
          <Form.Item
            name="matchText"
            label={t('admin.matchText')}
            rules={[{ required: true, whitespace: true, message: t('admin.matchRequired') }, { max: 100 }]}
          >
            <Input maxLength={100} />
          </Form.Item>
          <Form.Item
            name="stationName"
            label={t('admin.stationName')}
            rules={[{ required: true, whitespace: true, message: t('admin.stationNameRequired') }, { max: 100 }]}
          >
            <Input maxLength={100} />
          </Form.Item>
        </Form>
      </Modal>

      <Card
        title={t('admin.modelOverrideTitle')}
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={openOverrideCreate}>
            {t('admin.mappingAdd')}
          </Button>
        }
        style={{ marginTop: 16 }}
      >
        <Typography.Paragraph type="secondary">
          {t('admin.modelOverrideDescription')}
        </Typography.Paragraph>
        {overrideError && (
          <Alert type="error" showIcon message={(overrideError as Error).message} style={{ marginBottom: 16 }} />
        )}
        {availableModelsError && (
          <Alert type="error" showIcon message={(availableModelsError as Error).message} style={{ marginBottom: 16 }} />
        )}
        <Table<ModelOverride>
          rowKey="id"
          loading={overrideLoading}
          dataSource={overrideData}
          pagination={false}
          columns={[
            { title: t('admin.overrideModel'), dataIndex: 'model' },
            { title: t('stats.product'), dataIndex: 'productName', render: (value: string | null) => value || '-' },
            { title: t('admin.stationName'), dataIndex: 'stationName', render: (value: string | null) => value || '-' },
            {
              title: t('admin.actions'),
              key: 'actions',
              render: (_, mapping) => (
                <Space>
                  <Button
                    icon={<EditOutlined />}
                    aria-label={t('admin.mappingEdit')}
                    onClick={() => openOverrideEdit(mapping)}
                  />
                  <Popconfirm
                    title={t('admin.mappingDeleteConfirm')}
                    okText={t('files.ok')}
                    cancelText={t('files.cancel')}
                    okButtonProps={{ danger: true }}
                    onConfirm={() => removeOverride(mapping.id)}
                  >
                    <Button danger icon={<DeleteOutlined />} aria-label={t('admin.mappingDelete')} />
                  </Popconfirm>
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        title={t(editingOverride ? 'admin.mappingEdit' : 'admin.mappingAdd')}
        open={overrideModalOpen}
        onOk={saveOverride}
        onCancel={() => setOverrideModalOpen(false)}
        okText={t('admin.mappingSave')}
        cancelText={t('files.cancel')}
        destroyOnHidden
      >
        <Form form={overrideForm} layout="vertical">
          <Form.Item
            name="model"
            label={t('admin.overrideModel')}
            rules={[{ required: true, whitespace: true, message: t('admin.overrideModelRequired') }, { max: 150 }]}
          >
            <AutoComplete
              allowClear
              options={availableModels.map((model) => ({ value: model }))}
              filterOption={(inputValue, option) =>
                (option?.value ?? '').toLowerCase().includes(inputValue.toLowerCase())
              }
              placeholder={t('admin.modelSearchPlaceholder')}
            >
              <Input maxLength={150} />
            </AutoComplete>
          </Form.Item>
          <Form.Item name="productName" label={t('stats.product')} rules={[{ max: 100 }]}>
            <AutoComplete
              allowClear
              options={productNameOptions}
              filterOption={(inputValue, option) =>
                (option?.value ?? '').toLowerCase().includes(inputValue.toLowerCase())
              }
            >
              <Input maxLength={100} />
            </AutoComplete>
          </Form.Item>
          <Form.Item name="stationName" label={t('admin.stationName')} rules={[{ max: 100 }]}>
            <AutoComplete
              allowClear
              options={stationNameOptions}
              filterOption={(inputValue, option) =>
                (option?.value ?? '').toLowerCase().includes(inputValue.toLowerCase())
              }
            >
              <Input maxLength={100} />
            </AutoComplete>
          </Form.Item>
          <Typography.Text type="secondary">{t('admin.overrideValueRequired')}</Typography.Text>
        </Form>
      </Modal>
    </div>
  );
}
