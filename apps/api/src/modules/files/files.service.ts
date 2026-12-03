import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { existsSync, mkdirSync } from 'fs';
import { unlink } from 'fs/promises';
import { join } from 'path';
import { ILike, Repository } from 'typeorm';
import { FileEntity } from './file.entity';

export const UPLOAD_DIR = join(process.cwd(), 'uploads');
mkdirSync(UPLOAD_DIR, { recursive: true });

@Injectable()
export class FilesService {
  constructor(@InjectRepository(FileEntity) private repo: Repository<FileEntity>) {}

  list(keyword?: string) {
    return this.repo.find({
      where: keyword ? { originalName: ILike(`%${keyword}%`) } : {},
      order: { createdAt: 'DESC' },
    });
  }

  create(file: Express.Multer.File, description?: string) {
    // multer đọc tên file theo latin1, đổi lại utf8 để giữ tiếng Việt
    const originalName = Buffer.from(file.originalname, 'latin1').toString('utf8');
    return this.repo.save(
      this.repo.create({
        originalName,
        storedName: file.filename,
        mimeType: file.mimetype,
        size: file.size,
        description: description || undefined,
      }),
    );
  }

  async getForDownload(id: string) {
    const f = await this.repo.findOne({ where: { id } });
    const path = f && join(UPLOAD_DIR, f.storedName);
    if (!f || !path || !existsSync(path)) throw new NotFoundException('Không tìm thấy file');
    return { path, name: f.originalName };
  }

  async remove(id: string) {
    const f = await this.repo.findOne({ where: { id } });
    if (!f) throw new NotFoundException('Không tìm thấy file');
    await unlink(join(UPLOAD_DIR, f.storedName)).catch(() => undefined);
    await this.repo.remove(f);
    return { deleted: true };
  }
}