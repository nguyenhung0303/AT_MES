import { useMemo, useState } from 'react';
import { diffLines } from 'diff';
import { Alert, Switch } from 'antd';
import { useI18n } from '../../i18n/useI18n';

function format(text: string | null) {
  if (!text) return '';
  if (text.length > 2000000) return text;
  return JSON.stringify(JSON.parse(text.replace(/^\uFEFF/, '')), null, 2);
}

function compare(before: string, after: string) {
  if (before === after) return [];
  if (before.length + after.length > 4000000) return null;
  const parts = diffLines(before, after, { timeout: 350, maxEditLength: 6000 });
  if (!parts) return null;
  let left = 0,
    right = 0;
  return parts.flatMap((part) =>
    part.value
      .replace(/\n$/, '')
      .split('\n')
      .map((line) => ({
        line,
        left: part.added ? null : ++left,
        right: part.removed ? null : ++right,
        mark: part.added ? '+' : part.removed ? '-' : ' ',
      })),
  );
}

export default function ModelDiff({ before, after }: { before?: string | null; after: string | null }) {
  const { lang } = useI18n();
  const s = (vi: string, en: string, zh: string) => (lang === 'vi' ? vi : lang === 'zh' ? zh : en);
  const [full, setFull] = useState(false);
  const content = useMemo(() => format(after), [after]);
  const changes = useMemo(
    () => (before === undefined ? undefined : compare(format(before), content)),
    [before, content],
  );
  if (changes === undefined)
    return <pre className="ml-json">{content || s('Không có tệp', 'No file', '无文件')}</pre>;
  if (!changes || changes.length > 35000)
    return (
      <>
        <Alert
          type="warning"
          showIcon
          title={s(
            'Tệp lớn, chỉ hiển thị nội dung bản đang xem.',
            'Large file. Showing selected version only.',
            '文件过大，仅显示所选版本。',
          )}
        />
        <pre className="ml-json">{content}</pre>
      </>
    );
  if (!changes.length)
    return (
      <>
        <div className="ml-note">{s('Không có thay đổi', 'No changes', '无变化')}</div>
        {content && <pre className="ml-json">{content}</pre>}
      </>
    );
  const added = changes.filter((r) => r.mark === '+').length;
  const removed = changes.filter((r) => r.mark === '-').length;
  const visible = changes.map(
    (_, i) => full || changes.slice(Math.max(0, i - 3), i + 4).some((r) => r.mark !== ' '),
  );
  return (
    <>
      <div className="ml-toolbar ml-summary">
        <span>
          <b className="ml-positive">+{added}</b> <b className="ml-negative">−{removed}</b>{' '}
          {s('dòng', 'lines', '行')}
        </span>
        <label>
          <Switch size="small" checked={full} onChange={setFull} />{' '}
          {s('Hiện toàn bộ', 'Show all', '全部显示')}
        </label>
      </div>
      <div className="ml-code" tabIndex={0}>
        {changes.map(({ line, mark, left, right }, i) => {
          if (!visible[i]) return null;
          const gap = i > 0 && !visible[i - 1];
          return (
            <div key={i}>
              {gap && <div className="ml-gap">···</div>}
              <div className={'ml-line ' + (mark === '+' ? 'ml-add' : mark === '-' ? 'ml-remove' : '')}>
                <span>{left}</span>
                <span>{right}</span>
                <b>{mark}</b>
                <code>{line}</code>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
