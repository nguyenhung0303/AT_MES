import { apiFetch } from '../../auth';
import { API_BASE } from '../../config';

export interface Version {
  version: number;
  base: number | null;
  models: string[];
  bytes: number;
  count: number;
  by: string;
  note: string;
  created: string;
  status: 'approved' | 'pending' | 'rejected';
  reviewer?: string;
  reviewed?: string;
  source?: string;
}
export interface Station {
  id: string;
  active: number | null;
  history: Version[];
  report: { time: string; model: string; version: number | null; state: string } | null;
}
export interface Overview {
  admin: boolean;
  time: string;
  machines: Station[];
}
export interface Entry {
  path: string;
  hash: string;
  size: number;
}
const url = API_BASE + '/vision-config/';
export async function request<T>(path: string, body?: object): Promise<T> {
  const file = body instanceof Blob;
  const response = await apiFetch(
    url + path,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': file ? 'application/octet-stream' : 'application/json' },
          body: file ? body : JSON.stringify(body),
        }
      : {},
  );
  if (!response.ok)
    throw Error((await response.json().catch(() => null))?.message || 'HTTP ' + response.status);
  return response.json();
}
export const manifest = (id: string, version: number) =>
  request<{ files: Entry[] }>(id + '/versions/' + version);

async function readFile(id: string, v: number, entry: Entry) {
  const response = await apiFetch(url + id + '/versions/' + v + '/blobs/' + entry.hash);
  if (!response.ok) throw Error(entry.path + ' · HTTP ' + response.status);
  return response;
}

export const recipeFiles = (list: FileList) =>
  Array.from(list, (file) => ({
    file,
    path: file.webkitRelativePath.split('/').slice(1).join('/'),
  })).filter(({ path }) =>
    /^(?:config\/[^/]+\.json|AutoRun\/[^/]+\.json|ShapeModels\/[^/]+\.(?:shm|png)|TemplateModels\/(?:Multi\/)?[^/]+\.(?:ncc|png)|SampleImages\/[^/]+\.(?:png|jpe?g|bmp|tiff?))$/i.test(
      path,
    ),
  );

export async function upload(
  id: string,
  input: ReturnType<typeof recipeFiles>,
  note: string,
  progress: (n: number) => void,
) {
  const files = [];
  for (const { file, path } of input) {
    let data: Blob = file;
    if (/^config\//i.test(path)) {
      const product = JSON.parse(await file.text());
      const fields = ['CountPass', 'CountFail', 'PercentPass', 'LastAutoResetTime', 'LastCycleTimeSeconds'];
      if (fields.some((key) => Object.hasOwn(product, key))) {
        for (const key of fields) delete product[key];
        data = new Blob([JSON.stringify(product, null, 2)]);
      }
    }
    const { hash } = await request<{ hash: string }>(id + '/files', data);
    files.push({ path, hash });
    progress(Math.round((files.length * 100) / input.length));
  }
  return request<{ version: number }>(id + '/versions', { files, note });
}

export async function download(id: string, v: number, progress: (n: number) => void) {
  const { zipSync } = await import('fflate');
  const { files } = await manifest(id, v);
  const contents: Record<string, Uint8Array> = {};
  let done = 0;
  for (const entry of files) {
    const response = await readFile(id, v, entry);
    contents[entry.path] = new Uint8Array(await response.arrayBuffer());
    progress(Math.round((++done * 100) / files.length));
  }
  const bytes = zipSync(contents, { level: 0 });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/zip' }));
  link.download = id + '-V' + v + '.zip';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export async function compare(id: string, base: number, v: number, oldFile: Entry, newFile: Entry) {
  const before = await (await readFile(id, base, oldFile)).json();
  const after = await (await readFile(id, v, newFile)).json();
  const lines: string[] = [];
  function diff(a: unknown, b: unknown, key: string) {
    if (a === b || lines.length >= 500) return;
    if (a && b && typeof a === 'object' && typeof b === 'object') {
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
        diff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], key ? key + '.' + k : k);
      }
    } else {
      const display = (x: unknown) => (x === undefined ? '∅' : JSON.stringify(x).slice(0, 300));
      lines.push(key + '    ' + display(a) + '  →  ' + display(b));
    }
  }
  diff(before, after, '');
  if (lines.length >= 500) lines.push('…');
  return lines.join('\n');
}
