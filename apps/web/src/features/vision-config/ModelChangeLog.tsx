import { useMemo, useState } from 'react';
import { Alert, Button, Empty, Input } from 'antd';
import {
  SearchOutlined,
  ArrowRightOutlined,
  DeleteOutlined,
  PlusOutlined,
  DragOutlined,
  ExpandOutlined,
  RotateRightOutlined,
  EditOutlined,
  InfoCircleOutlined,
} from '@ant-design/icons';
import { useI18n } from '../../i18n/useI18n';
import { modelChanges, type Change } from './modelChanges';

type Pair = { config: string | null; autoRun: string | null };
type Props = { before: Pair; after: Pair; base: string; source: string };

const icons = {
  add: PlusOutlined,
  remove: DeleteOutlined,
  move: DragOutlined,
  resize: ExpandOutlined,
  rotate: RotateRightOutlined,
  edit: EditOutlined,
  identity: InfoCircleOutlined,
};

function Entry({ items, lang }: { items: Change[]; lang: string }) {
  const first = items[0];
  const { action, summary } = first;
  const Icon = icons[action ?? 'edit'];
  const compact = action === 'add' || action === 'remove' || action === 'identity';
  const title = summary || [first.file, ...first.path].join(' › ');
  return (
    <section className={'ml-entry ml-entry-' + (action ?? 'edit')}>
      <span className="ml-entry-icon">
        <Icon />
      </span>
      <div>
        <strong>{title}</strong>
        {!compact && (
          <div className="ml-parameters">
            {items.map(({ field, key, from, to }, i) => {
              const geometry = action === 'move' || action === 'resize' || action === 'rotate';
              const format = (v?: string) =>
                v !== undefined && geometry && Number.isFinite(Number(v)) ? Number(v).toFixed(2) : v;
              const tiny = from !== to && format(from) === format(to);
              const added = lang === 'vi' ? 'Thêm mới' : lang === 'zh' ? '新增' : 'Added';
              const removed = lang === 'vi' ? 'Đã xóa' : lang === 'zh' ? '已删除' : 'Removed';
              return (
                <span key={i} className="ml-log-change">
                  <span title={key}>{field}</span>
                  {from === undefined ? (
                    <small>{added}</small>
                  ) : (
                    <del title={from}>{tiny ? from : format(from)}</del>
                  )}
                  <ArrowRightOutlined />
                  {to === undefined ? (
                    <small>{removed}</small>
                  ) : (
                    <ins title={to}>{tiny ? to : format(to)}</ins>
                  )}
                </span>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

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
        normalize(
          [row.file, ...row.path, row.summary, row.field, row.key, row.from, row.to].join(' '),
        ).includes(text),
      )
    : rows;
  const groups = new Map<string, typeof rows>();
  for (const row of matches) {
    const id = JSON.stringify([row.file, row.action, row.summary ?? row.path]);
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
          {groups.size} {s('thay đổi', 'changes', '处变更')} · {base} → {source}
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
          {[...groups.entries()].slice(0, count).map(([id, items]) => (
            <Entry key={id} items={items} lang={lang} />
          ))}
          {count < groups.size && (
            <Button block type="link" onClick={() => setCount((n) => n + 100)}>
              {s('Xem thêm', 'Show more', '查看更多')}
            </Button>
          )}
        </div>
      )}
    </>
  );
}
