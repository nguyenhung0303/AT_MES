import { useMemo, useState } from 'react';
import { Alert, Button, Empty, Input } from 'antd';
import { SearchOutlined, ArrowRightOutlined } from '@ant-design/icons';
import { useI18n } from '../../i18n/useI18n';
import { modelChanges } from './modelChanges';

type Pair = { config: string | null; autoRun: string | null };
type Props = { before: Pair; after: Pair; base: string; source: string };

export default function ModelChangeLog({ before, after, base, source }: Props) {
  const { lang } = useI18n();
  const s = (vi: string, en: string, zh: string) => (lang === 'vi' ? vi : lang === 'zh' ? zh : en);
  const [search, setSearch] = useState('');
  const [count, setCount] = useState(100);
  const { rows, limited } = useMemo(() => modelChanges(before, after, lang), [before, after, lang]);
  const normalize = (text: string) =>
    text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd').replace(/\s+/g, '');
  const text = normalize(search);
  const matches = text
    ? rows.filter((row) =>
        normalize([row.file, ...row.path, row.field, row.key, row.from, row.to].join(' ')).includes(text),
      )
    : rows;
  const groups = new Map<string, typeof rows>();
  for (const row of matches.slice(0, count)) {
    const id = JSON.stringify([row.file, ...row.path]);
    const group = groups.get(id);
    if (group) group.push(row);
    else groups.set(id, [row]);
  }
  return (
    <>
      {limited && (
        <Alert
          type="warning"
          showIcon
          title={s(
            'Nhật ký rút gọn do dữ liệu lớn. Xem thêm trong Config và AutoRun.',
            'Partial log for large data. See Config and AutoRun.',
            '数据较大，日志已缩短，请查看配置和自动运行。',
          )}
        />
      )}
      <div className="ml-toolbar ml-log-bar">
        <strong>
          {matches.length} {s('thay đổi', 'changes', '处变更')} · {base} → {source}
        </strong>
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder={s(
            'Tìm ROI, bước hoặc thông số',
            'Find ROI, step or parameter',
            '搜索 ROI、步骤或参数',
          )}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setCount(100);
          }}
        />
      </div>
      {!matches.length ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={
            text
              ? s('Không tìm thấy thay đổi phù hợp', 'No matching changes', '未找到匹配的更改')
              : s(
                  'Không có thay đổi thông số để hiển thị',
                  'No parameter changes to display',
                  '没有参数变化可显示',
                )
          }
        />
      ) : (
        <div className="ml-log" tabIndex={0} key={text}>
          <div className="ml-log-grid ml-log-columns">
            <span>{s('Thông số', 'Parameter', '参数')}</span>
            <span>
              {s('Trước', 'Before', '之前')} · {base}
            </span>
            <span aria-hidden="true" />
            <span>
              {s('Sau', 'After', '之后')} · {source}
            </span>
          </div>
          {[...groups.entries()].map(([id, items]) => (
            <section key={id}>
              <div className="ml-log-path">
                <b>{items[0].file}</b>
                {items[0].path.map((part, i) => (
                  <span key={i}>{part}</span>
                ))}
              </div>
              {items.map(({ field, from, to, key }, i) => (
                <div key={i} className="ml-log-grid ml-log-change">
                  <span title={key}>{field}</span>
                  <span>
                    {from === undefined ? <small>{s('Thêm mới', 'Added', '新增')}</small> : <del>{from}</del>}
                  </span>
                  <ArrowRightOutlined />
                  <span>
                    {to === undefined ? <small>{s('Đã xóa', 'Removed', '已删除')}</small> : <ins>{to}</ins>}
                  </span>
                </div>
              ))}
            </section>
          ))}
          {count < matches.length && (
            <Button block type="link" onClick={() => setCount((n) => n + 100)}>
              {s('Xem thêm', 'Show more', '查看更多')}
            </Button>
          )}
        </div>
      )}
    </>
  );
}
