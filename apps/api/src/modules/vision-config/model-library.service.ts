import {
  BadRequestException,
  ConflictException,
  Injectable,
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
type Approval = { version: number; by: string; at: string; source: string; fingerprint: string };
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
  private readonly approved: string;

  constructor(config: ConfigService) {
    const root = resolve(config.get<string>('VISION_CONFIG_DIR') || 'vision-config');
    this.incoming = join(root, 'Incoming');
    this.approved = join(root, 'Approved');
  }

  private async history(model: string) {
    const root = await stat(this.approved);
    if (!root) return [];
    if (!root.isDirectory()) throw new ConflictException('Thư mục Approved không hợp lệ.');
    const dir = join(this.approved, model);
    const versions = (await folders(dir)).filter((v) => release.test(v));
    return Promise.all(
      versions
        .sort((a, b) => Number(b.slice(1)) - Number(a.slice(1)))
        .map(async (v) => {
          const meta: Approval = JSON.parse(
            (await read(join(dir, v, 'approval.json'), 16384)).toString('utf8'),
          );
          if ('V' + meta.version !== v || !/^[0-9a-f]{64}$/.test(meta.fingerprint))
            throw new ConflictException('Lỗi thông tin bản duyệt ' + model + ' ' + v);
          return meta;
        }),
    );
  }

  async list() {
    const incoming = new Set(await folders(this.incoming));
    const approved = new Set(await folders(this.approved));
    const models = [];
    for (const model of new Set([...incoming, ...approved])) {
      const dir = join(this.incoming, model);
      const sources = [];
      if (incoming.has(model)) {
        const variants = (await folders(dir)).filter((v) => variant.test(v)).sort();
        for (const source of ['original', ...variants]) {
          const folder = source === 'original' ? dir : join(dir, source);
          const [config, autoRun] = await Promise.all([
            size(join(folder, 'config.json')),
            size(join(folder, 'AutoRun.json')),
          ]);
          if (config !== null || autoRun !== null) sources.push({ source, config, autoRun });
        }
      }
      const history = approved.has(model) ? await this.history(model) : [];
      if (sources.length || history.length) models.push({ model, sources, history });
    }
    return {
      models: models.sort((a, b) => a.model.localeCompare(b.model, 'vi', { numeric: true })),
      time: new Date().toISOString(),
    };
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
    const parent = archived ? this.approved : this.incoming;
    if (!(await folders(parent)).includes(model)) throw new NotFoundException('Không tìm thấy model.');
    const root = join(parent, model);
    if (source !== 'original' && !(await folders(root)).includes(source))
      throw new NotFoundException('Không tìm thấy phiên bản.');
    const dir = source === 'original' ? root : join(root, source);
    const config = await read(join(dir, 'config.json'));
    const autoRun = await read(join(dir, 'AutoRun.json'));
    validateVisionJson('config/' + model + '.json', config);
    validateVisionJson('AutoRun/' + model + '.json', autoRun);
    const fingerprint = hash(hash(config) + hash(autoRun));
    const history = await this.history(model);
    if (archived && history.find((item) => 'V' + item.version === source)?.fingerprint !== fingerprint)
      throw new ConflictException('Bản đã duyệt bị thay đổi.');
    return { config, autoRun, fingerprint, current: history[0] };
  }

  async preview(input: ModelSelection) {
    const { config, autoRun, fingerprint, current } = await this.pair(input);
    return {
      config: config.toString('utf8'),
      autoRun: autoRun.toString('utf8'),
      fingerprint,
      active: current?.version ?? 0,
      isCurrent: current?.fingerprint === fingerprint,
    };
  }

  async approve(input: ModelSelection & { fingerprint: string; active: number }, by: string) {
    const { config, autoRun, fingerprint, current } = await this.pair(input);
    if (input.fingerprint !== fingerprint || input.active !== (current?.version ?? 0))
      throw new ConflictException('Dữ liệu vừa thay đổi. Mở lại bản xem trước.');
    if (current?.fingerprint === fingerprint) throw new ConflictException('Đây đã là bản chuẩn.');
    const version = input.active + 1;
    const meta: Approval = { version, by, at: new Date().toISOString(), source: input.source, fingerprint };
    const dir = join(this.approved, input.model);
    await mkdir(dir, { recursive: true });
    const temp = join(dir, '.pending-' + randomUUID());
    await mkdir(temp);
    try {
      await writeFile(join(temp, 'config.json'), config);
      await writeFile(join(temp, 'AutoRun.json'), autoRun);
      await writeFile(join(temp, 'approval.json'), JSON.stringify(meta, null, 2));
      // Competing reviews target the same version. A published nonempty directory cannot be replaced.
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
