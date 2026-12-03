import {
  BadRequestException, Body, Controller, Delete, Get, Param, Post, Query, Res,
  UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { randomUUID } from 'crypto';
import { diskStorage } from 'multer';
import { extname } from 'path';
import { FilesService, UPLOAD_DIR } from './files.service';

@Controller('files')
export class FilesController {
  constructor(private readonly service: FilesService) {}

  @Get()
  list(@Query('keyword') keyword?: string) {
    return this.service.list(keyword?.trim() || undefined);
  }

  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: UPLOAD_DIR,
        filename: (_req, file, cb) => cb(null, randomUUID() + extname(file.originalname).toLowerCase()),
      }),
      limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB
    }),
  )
  upload(@UploadedFile() file: Express.Multer.File, @Body('description') description?: string) {
    if (!file) throw new BadRequestException('Chưa chọn file');
    return this.service.create(file, description);
  }

  @Get(':id/download')
  async download(@Param('id') id: string, @Res() res: Response) {
    const { path, name } = await this.service.getForDownload(id);
    res.download(path, name); // tự xử lý tên file tiếng Việt
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.service.remove(id);
  }
}