import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { validateVisionJson } from './vision-config.service';

export type ModelSelection = { model: string; source: string };
type Revision = {
  version: number;
  by: string;
  at: string;
  source: string;
  fingerprint: string;
  config?: number | null;
  autoRun?: number | null;
  kind?: 'config' | 'AutoRun' | 'restore' | 'original';
  savedAt?: string;
};
type Pair = { config: Buffer | null; autoRun: Buffer | null; fingerprint: string };
const save = /^Save-\d{19}-[a-f0-9]{32}$/;
const variant = /^Ban-khac-[a-f0-9]{16}$/;
const release = /^V[1-9]\d{0,8}$/;
const maxBytes = 64 * 1024 * 1024;
const hash = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');
const valid = (name: string) =>
  typeof name === 'string' &&
  name.length > 0 &&
  name.length <= 240 &&
  !/^(?:\.pending-|(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$))|[<>:"/\\|?*\x00-\x1f]|[. ]$/i.test(name);

async function stat(path: string) {
  return lstat(path).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw e;
    return null;
  });
}

async function folders(path: string) {
  const info = await stat(path);
  if (!info) return [];
  if (!info.isDirectory()) throw new ConflictException('Thư mục cấu hình không hợp lệ.');
  return (await readdir(path, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && valid(entry.name))
    .map((entry) => entry.name);
}

async function size(path: string) {
  const file = await stat(path);
  return file?.isFile() ? file.size : null;
}

// The SMB inbox is writable by workstations. Only open regular files at fixed names.
async function read(path: string, limit = maxBytes) {
  if ((await size(path)) === null) throw new BadRequestException('Thiếu tệp hoặc tệp là liên kết.');
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const info = await file.stat();
    if (!info.isFile() || !info.size) throw new BadRequestException('Tệp trống hoặc không hợp lệ.');
    if (info.size > limit) throw new PayloadTooLargeException('Tệp vượt giới hạn kích thước.');
    const data = Buffer.alloc(info.size);
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await file.read(data, offset, data.length - offset, offset);
      if (!bytesRead) throw new ConflictException('Tệp vừa thay đổi. Hãy tải lại.');
      offset += bytesRead;
    }
    return data;
  } finally {
    await file.close();
  }
}

@Injectable()
export class ModelLibraryService {
  private readonly incoming: string;
  private readonly archive: string;
  private timer?: NodeJS.Timeout;
  // Archived revisions are append-only. Reuse their small metadata on the polling
  // path, but always recheck the requested revision and latest on preview/restore.
  private readonly revisions = new Map<string, Revision>();
  private scanning?: Promise<Awaited<ReturnType<ModelLibraryService['scan']>>>;
  private readonly logger = new Logger(ModelLibraryService.name);

  constructor(config: ConfigService) {
    const root = resolve(config.get<string>('VISION_CONFIG_DIR') || 'vision-config');
    this.incoming = join(root, 'Incoming');
    // Retain the old directory name so existing V1…Vn remain available.
    this.archive = join(root, 'Approved');
  }

  onModuleInit() {
    this.timer = setInterval(() => {
      void this.list().catch((e) => this.logger.error(String(e)));
    }, 15000);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async history(model: string, requested?: string) {
    const root = await stat(this.archive);
    if (!root) return [];
    if (!root.isDirectory()) throw new ConflictException('Thư mục lịch sử không hợp lệ.');
    const dir = join(this.archive, model);
    const versions = (await folders(dir)).filter((v) => release.test(v));
    const result: Revision[] = [];
    for (const v of versions.sort((a, b) => Number(b.slice(1)) - Number(a.slice(1)))) {
      const key = join(dir, v, 'approval.json');
      const cached = this.revisions.get(key);
      if (cached && v !== requested && (!requested || result.length)) {
        result.push(cached);
        continue;
      }
      const meta: Revision = JSON.parse((await read(key, 16384)).toString('utf8'));
      if ('V' + meta.version !== v || !/^[0-9a-f]{64}$/.test(meta.fingerprint))
        throw new ConflictException('Lỗi thông tin phiên bản ' + model + ' ' + v);
      if (meta.config === undefined) meta.config = await size(join(dir, v, 'config.json'));
      if (meta.autoRun === undefined) meta.autoRun = await size(join(dir, v, 'AutoRun.json'));
      this.revisions.set(key, meta);
      result.push(meta);
    }
    return result;
  }

  // The background scan and browser refreshes share one importer. A retry uses the
  // same save ID, while two intentional Saves with identical content remain distinct.
  list() {
    if (!this.scanning)
      this.scanning = this.scan().finally(() => {
        this.scanning = undefined;
      });
    return this.scanning;
  }

  private async scan() {
    const incoming = new Set(await folders(this.incoming));
    const models = [];
    for (const model of new Set([...incoming, ...(await folders(this.archive))])) {
      const sources = [];
      const history = await this.history(model);
      const known = new Set(history.map((h) => h.source));
      let failures = 0;
      if (incoming.has(model)) {
        const dir = join(this.incoming, model);
        const children = await folders(dir);
        for (const source of ['original', ...children.filter((s) => variant.test(s)).sort()]) {
          const folder = source === 'original' ? dir : join(dir, source);
          const config = await size(join(folder, 'config.json')),
            autoRun = await size(join(folder, 'AutoRun.json'));
          if (config !== null || autoRun !== null) sources.push({ source, config, autoRun });
        }
        const queue = children.filter((v) => save.test(v) && !known.has(v)).sort();
        if (!history.length && sources.some((s) => s.source === 'original')) queue.unshift('original');
        for (const source of queue) {
          try {
            const folder = source === 'original' ? dir : join(dir, source);
            const pair = await this.readPair(model, folder);
            let info: Pick<Revision, 'source' | 'by' | 'kind' | 'savedAt'> = {
              source,
              by: 'VISION',
              kind: 'original',
            };
            if (source !== 'original') {
              const receipt = JSON.parse((await read(join(folder, 'save.json'), 16384)).toString('utf8'));
              if (
                receipt.id !== source ||
                typeof receipt.model !== 'string' ||
                receipt.model.toLowerCase() !== model.toLowerCase() ||
                !['config', 'AutoRun'].includes(receipt.kind) ||
                typeof receipt.by !== 'string' ||
                typeof receipt.at !== 'string' ||
                !Number.isFinite(Date.parse(receipt.at)) ||
                !receipt.files?.[receipt.kind + '.json'] ||
                (receipt.files['config.json'] ?? null) !== (pair.config ? hash(pair.config) : null) ||
                (receipt.files['AutoRun.json'] ?? null) !== (pair.autoRun ? hash(pair.autoRun) : null)
              )
                throw new BadRequestException('Gói lưu không khớp.');
              info = { source, by: receipt.by.slice(0, 120), kind: receipt.kind, savedAt: receipt.at };
            }
            const revision = await this.append(model, pair, history[0]?.version ?? 0, info);
            history.unshift(revision);
          } catch (error) {
            if (error instanceof ConflictException) throw error;
            failures++;
          }
        }
      }
      if (sources.length || history.length || failures) models.push({ model, sources, history, failures });
    }
    return {
      models: models.sort((a, b) => a.model.localeCompare(b.model, 'vi', { numeric: true })),
      time: new Date().toISOString(),
    };
  }

  private async readPair(model: string, dir: string): Promise<Pair> {
    if (!(await stat(dir))?.isDirectory()) throw new BadRequestException('Thư mục không hợp lệ.');
    const optional = async (file: string) => ((await stat(file)) ? read(file) : null);
    const config = await optional(join(dir, 'config.json'));
    const autoRun = await optional(join(dir, 'AutoRun.json'));
    if (!config && !autoRun) throw new BadRequestException('Không có tệp.');
    if (config) validateVisionJson('config/' + model + '.json', config);
    if (autoRun) validateVisionJson('AutoRun/' + model + '.json', autoRun);
    const fingerprint = hash((config ? hash(config) : '-') + (autoRun ? hash(autoRun) : '-'));
    return { config, autoRun, fingerprint };
  }

  private async pair(input: ModelSelection) {
    const { model, source } = input || {};
    if (
      !valid(model) ||
      typeof source !== 'string' ||
      !(source === 'original' || variant.test(source) || release.test(source))
    )
      throw new BadRequestException('Tên model hoặc phiên bản không hợp lệ.');
    const archived = release.test(source);
    const parent = archived ? this.archive : this.incoming;
    if (!(await folders(parent)).includes(model)) throw new NotFoundException('Không tìm thấy model.');
    const root = join(parent, model);
    if (source !== 'original' && !(await folders(root)).includes(source))
      throw new NotFoundException('Không tìm thấy phiên bản.');
    const pair = await this.readPair(model, source === 'original' ? root : join(root, source));
    const history = await this.history(model, source);
    if (archived && history.find((h) => 'V' + h.version === source)?.fingerprint !== pair.fingerprint)
      throw new ConflictException('Nội dung lịch sử đã bị thay đổi.');
    return { ...pair, current: history[0] };
  }

  async preview(input: ModelSelection) {
    const { config, autoRun, fingerprint, current } = await this.pair(input);
    return {
      config: config?.toString('utf8') ?? null,
      autoRun: autoRun?.toString('utf8') ?? null,
      fingerprint,
      active: current?.version ?? 0,
      isCurrent: current?.fingerprint === fingerprint,
    };
  }

  async restore(input: ModelSelection & { fingerprint: string; active: number }, by: string) {
    await this.list();
    const pair = await this.pair(input);
    if (input.fingerprint !== pair.fingerprint || input.active !== (pair.current?.version ?? 0))
      throw new ConflictException('Vừa có phiên bản mới. Hãy mở lại lịch sử.');
    if (!pair.config || !pair.autoRun)
      throw new BadRequestException('Cần đủ Config và AutoRun để khôi phục.');
    if (pair.current?.fingerprint === pair.fingerprint)
      throw new ConflictException('Nội dung đã là bản mới nhất.');
    return this.append(input.model, pair, input.active, { source: input.source, by, kind: 'restore' });
  }

  private async append(
    model: string,
    pair: Pair,
    active: number,
    info: Pick<Revision, 'source' | 'by' | 'kind' | 'savedAt'>,
  ) {
    const version = active + 1;
    const meta: Revision = {
      ...info,
      version,
      at: new Date().toISOString(),
      fingerprint: pair.fingerprint,
      config: pair.config?.length ?? null,
      autoRun: pair.autoRun?.length ?? null,
    };
    const dir = join(this.archive, model);
    await mkdir(dir, { recursive: true });
    const temp = join(dir, '.pending-' + randomUUID());
    await mkdir(temp);
    try {
      if (pair.config) await writeFile(join(temp, 'config.json'), pair.config);
      if (pair.autoRun) await writeFile(join(temp, 'AutoRun.json'), pair.autoRun);
      await writeFile(join(temp, 'approval.json'), JSON.stringify(meta, null, 2));
      await rename(temp, join(dir, 'V' + version));
    } catch (e) {
      await rm(temp, { recursive: true, force: true });
      if (['EEXIST', 'ENOTEMPTY', 'EPERM'].includes((e as NodeJS.ErrnoException).code || ''))
        throw new ConflictException('Không thể lưu phiên bản. Kiểm tra quyền và tải lại.');
      throw e;
    }
    return meta;
  }
}
