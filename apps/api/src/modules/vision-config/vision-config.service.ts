import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Repository } from 'typeorm';
import { ConfigStation, type ConfigFile, type Release, type Report } from './config-station.entity';

const digest = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');
const machineName = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/;
const sha = /^[a-f0-9]{64}$/;
const paths =
  /^(?:config\/[^/]+\.json|AutoRun\/[^/]+\.json|ShapeModels\/[^/]+\.(?:shm|png)|TemplateModels\/(?:Multi\/)?[^/]+\.(?:ncc|png)|SampleImages\/[^/]+\.(?:png|jpe?g|bmp|tiff?))$/i;
const reserved = /[<>:"\\|?*\x00-\x1f]|[. ]$|^(?:con|prn|aux|nul|com\d|lpt\d)\./i;
const now = () => new Date().toISOString();

function requireValid(condition: unknown, message: string): asserts condition {
  if (!condition) throw new BadRequestException(message);
}

export async function readUpload(stream: AsyncIterable<Buffer>) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const part of stream) {
    size += part.length;
    if (size > 64 * 1024 * 1024) throw new PayloadTooLargeException('Tệp vượt 64 MB.');
    chunks.push(part);
  }
  requireValid(size > 0, 'Không có nội dung tệp.');
  return Buffer.concat(chunks);
}

@Injectable()
export class VisionConfigService {
  private root: string;
  constructor(
    @InjectRepository(ConfigStation) private readonly stations: Repository<ConfigStation>,
    config: ConfigService,
  ) {
    this.root = resolve(config.get<string>('VISION_CONFIG_DIR') || 'vision-config');
  }

  async station(id: string) {
    requireValid(typeof id === 'string' && machineName.test(id), 'Mã máy không hợp lệ.');
    const machine = await this.stations.findOneBy({ id });
    if (!machine) throw new NotFoundException('Máy chưa được đăng ký.');
    return machine;
  }

  async register(id: string, by: string, rotate: boolean) {
    requireValid(typeof id === 'string' && machineName.test(id), 'Mã máy không hợp lệ.');
    const token = randomBytes(32).toString('hex');
    const fields = { keyHash: digest(token), registeredBy: by, registeredAt: new Date() };
    if (rotate) {
      const change = await this.stations.update({ id }, { ...fields, report: null });
      if (!change.affected) throw new NotFoundException('Máy không tồn tại.');
    } else {
      try {
        await this.stations.insert({ id, ...fields });
      } catch (error) {
        if ((error as { code?: string }).code === '23505') throw new ConflictException('Mã máy đã tồn tại.');
        throw error;
      }
    }
    return { id, token };
  }

  async authenticate(id: string, authorization: string) {
    const token = /^Bearer ([a-f0-9]{64})$/.exec(authorization || '')?.[1];
    if (!token || !id || !machineName.test(id)) throw new UnauthorizedException();
    const row = await this.stations.findOne({ where: { id }, select: { id: true, keyHash: true } });
    if (!row || !timingSafeEqual(Buffer.from(digest(token), 'hex'), Buffer.from(row.keyHash, 'hex')))
      throw new UnauthorizedException();
  }

  async list(admin: boolean) {
    const rows = await this.stations.find({ order: { id: 'ASC' } });
    return {
      admin,
      time: now(),
      machines: rows.map(({ id, active, report, history, revision }) => ({
        id,
        active,
        report,
        revision,
        history: history.map(({ manifest, ...info }) => info),
      })),
    };
  }

  async report(id: string, data: Report) {
    requireValid(
      ['ready', 'changed', 'blocked', 'waiting', 'restored'].includes(data?.state),
      'Sai trạng thái.',
    );
    const { active } = await this.station(id);
    const report = {
      state: data.state,
      model: String(data.model || '').slice(0, 150),
      version: Number.isSafeInteger(data.version) ? data.version : null,
      time: now(),
    };
    // Do not overwrite a simultaneous approval when a station sends its heartbeat.
    await this.stations.update({ id }, { report });
    return { active };
  }

  private async store(id: string, bytes: Buffer) {
    const folder = join(this.root, digest(id));
    const hash = digest(bytes);
    await mkdir(folder, { recursive: true });
    const temp = join(folder, randomUUID() + '.tmp');
    try {
      await writeFile(temp, bytes, { flag: 'wx' });
      await rename(temp, join(folder, hash));
    } finally {
      await rm(temp, { force: true });
    }
    return hash;
  }

  async upload(id: string, data: Buffer, expected?: string) {
    await this.station(id);
    requireValid(data?.length && data.length <= 67108864, 'Kích thước tệp không hợp lệ.');
    if (expected !== undefined) requireValid(expected === digest(data), 'Mã tệp không khớp nội dung.');
    return { hash: await this.store(id, data) };
  }

  private async read(id: string, hash: string) {
    requireValid(typeof hash === 'string' && sha.test(hash), 'Mã tệp không hợp lệ.');
    const bytes = await readFile(join(this.root, digest(id), hash)).catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT') throw new NotFoundException('Thiếu tệp trên máy chủ.');
      throw e;
    });
    if (digest(bytes) !== hash) throw new ConflictException('Tệp trên máy chủ đã thay đổi.');
    return bytes;
  }

  private async files(machine: ConfigStation, version: number) {
    const item = machine.history.find((v) => v.version === version);
    if (!item) throw new NotFoundException('Chưa có phiên bản này.');
    return JSON.parse((await this.read(machine.id, item.manifest)).toString('utf8')) as ConfigFile[];
  }

  async manifest(id: string, requested?: number) {
    const m = await this.station(id);
    const version = requested ?? m.active;
    if (!version) return null;
    return { machine: id, version, files: await this.files(m, version) };
  }

  async download(id: string, hash: string, version?: number) {
    const manifest = await this.manifest(id, version);
    if (!manifest?.files.some((f) => f.hash === hash))
      throw new NotFoundException('Tệp không thuộc phiên bản.');
    return this.read(id, hash);
  }

  private async validate(id: string, files: ConfigFile[], destination?: string) {
    requireValid(Array.isArray(files) && files.length && files.length <= 4096, 'Cần 1–4096 tệp.');
    const names = new Set<string>(),
      models: string[] = [],
      entries: ConfigFile[] = [];
    let bytes = 0;
    for (const entry of files) {
      const name = entry?.path;
      requireValid(
        typeof name === 'string' &&
          name.length <= 180 &&
          paths.test(name) &&
          !name.split('/').some((part) => reserved.test(part)) &&
          !names.has(name.toLowerCase()),
        'Sai đường dẫn hoặc trùng tên tệp.',
      );
      names.add(name.toLowerCase());
      const data = await this.read(id, entry.hash);
      bytes += data.length;
      requireValid(bytes <= 1073741824, 'Gói cấu hình vượt 1 GB.');
      if (/\.json$/i.test(name)) {
        let doc: {
          Name?: string;
          FOVs?: unknown[];
          Nodes?: { Id: string }[];
          Connections?: { FromNodeId: string; ToNodeId: string }[];
        };
        try {
          doc = JSON.parse(data.toString('utf8').replace(/^\uFEFF/, ''));
        } catch {
          throw new BadRequestException('JSON lỗi trong ' + name);
        }
        if (/^config\//i.test(name)) {
          requireValid(
            typeof doc?.Name === 'string' &&
              doc.Name.trim() &&
              ('config/' + doc.Name + '.json').toLowerCase() === name.toLowerCase() &&
              Array.isArray(doc.FOVs) &&
              doc.FOVs.length,
            'Kiểm tra tên model và FOV trong ' + name,
          );
          models.push(doc.Name);
        } else {
          requireValid(Array.isArray(doc?.Nodes) && Array.isArray(doc.Connections), 'Sai AutoRun ' + name);
          const ids = new Set(doc.Nodes.map((n) => n?.Id));
          requireValid(
            ids.size === doc.Nodes.length &&
              doc.Nodes.every((n) => typeof n?.Id === 'string' && n.Id) &&
              doc.Connections.every((c) => ids.has(c?.FromNodeId) && ids.has(c?.ToNodeId)),
            'Sai liên kết ' + name,
          );
        }
      }
      entries.push({ path: name, hash: entry.hash, size: data.length });
      if (destination) await this.store(destination, data);
    }
    requireValid(models.length, 'Thiếu model trong thư mục config.');
    return { entries, models, bytes };
  }

  private async commit(m: ConfigStation) {
    const changed = await this.stations.update(
      { id: m.id, revision: m.revision },
      { active: m.active, history: m.history, revision: m.revision + 1 },
    );
    if (!changed.affected) throw new ConflictException('Máy vừa thay đổi. Vui lòng tải lại.');
  }

  async submit(
    id: string,
    files: ConfigFile[],
    by: string,
    note: string,
    source?: { id: string; version: number },
  ) {
    const m = await this.station(id);
    const { entries, models, bytes } = await this.validate(source?.id ?? id, files, source ? id : undefined);
    const manifest = await this.store(id, Buffer.from(JSON.stringify(entries)));
    const item: Release = {
      version: m.history.length + 1,
      base: m.active,
      manifest,
      models,
      bytes,
      count: entries.length,
      status: 'pending',
      note: String(note || '').slice(0, 240),
      created: now(),
      by,
      source: source && source.id + ' · V' + source.version,
    };
    m.history.unshift(item);
    await this.commit(m);
    return { version: item.version };
  }

  async decide(
    id: string,
    version: number,
    action: string,
    by: string,
    body: { active: number | null; target?: string },
  ) {
    const m = await this.station(id);
    const item = m.history.find((x) => x.version === version);
    if (!item || body?.active !== m.active)
      throw new ConflictException('Bản chuẩn đã thay đổi. Hãy kiểm tra lại.');
    if (action === 'copy') {
      requireValid(
        item.status === 'approved' && body.target && body.target !== id,
        'Cần bản đã duyệt và máy đích khác.',
      );
      return this.submit(body.target, await this.files(m, version), by, 'Sao chép từ ' + id, { id, version });
    }
    const restore = action === 'restore';
    requireValid(
      (restore && item.status === 'approved' && version !== m.active) ||
        (['approve', 'reject'].includes(action) && item.status === 'pending'),
      'Không thể xử lý trạng thái này.',
    );
    if (action !== 'reject') await this.validate(id, await this.files(m, version));
    const next = restore
      ? {
          ...item,
          version: m.history.length + 1,
          base: m.active,
          created: now(),
          by,
          source: id + ' · V' + version,
          note: 'Khôi phục V' + version,
        }
      : item;
    if (restore) m.history.unshift(next);
    next.status = action === 'reject' ? 'rejected' : 'approved';
    next.reviewed = now();
    next.reviewer = by;
    if (next.status === 'approved') m.active = next.version;
    await this.commit(m);
    return { version: next.version };
  }
}
