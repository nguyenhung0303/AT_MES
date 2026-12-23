import {
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  Get,
  Header,
  Injectable,
  Module,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Req,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { AdminGuard, isMesAdmin } from '../admin/admin.guard';
import { Public } from '../auth/public.decorator';
import { ConfigStation, type Report, type ConfigFile } from './config-station.entity';
import { VisionConfigService, readUpload } from './vision-config.service';

import { ModelLibraryService, type ModelSelection } from './model-library.service';

type Session = Request & { user: { sub: string } };
type Draft = { files: ConfigFile[]; note: string };

@Injectable()
class StationGuard implements CanActivate {
  constructor(private readonly service: VisionConfigService) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<Request>();
    await this.service.authenticate(String(req.params.id), req.headers.authorization || '');
    return true;
  }
}

// Desktop protocol uses its own per-station bearer key, never a MES user's token.
@Public()
@UseGuards(StationGuard)
@Controller('config/:id')
export class StationController {
  constructor(private readonly service: VisionConfigService) {}

  @Get('current')
  @Header('Cache-Control', 'no-store')
  async current(@Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    const manifest = await this.service.manifest(id);
    if (!manifest) {
      res.status(204);
      return;
    }
    return manifest;
  }

  @Post('report')
  report(@Param('id') id: string, @Body() data: Report) {
    return this.service.report(id, data);
  }

  @Get('blobs/:hash')
  async download(@Param('id') id: string, @Param('hash') hash: string) {
    return new StreamableFile(await this.service.download(id, hash));
  }

  @Put('blobs/:hash')
  async upload(@Param('id') id: string, @Param('hash') hash: string, @Req() req: Request) {
    return this.service.upload(id, await readUpload(req), hash);
  }

  @Post('versions')
  submit(@Param('id') id: string, @Body() draft: Draft) {
    return this.service.submit(id, draft?.files, id, draft?.note);
  }
}

@Controller('vision-config')
export class ConfigOverviewController {
  constructor(
    private readonly service: VisionConfigService,
    private readonly config: ConfigService,
    private readonly library: ModelLibraryService,
  ) {}

  @Get('access')
  @Header('Cache-Control', 'no-store')
  access(@Req() req: Session) {
    return { admin: isMesAdmin(this.config, req.user.sub) };
  }

  @UseGuards(AdminGuard)
  @Get('models')
  @Header('Cache-Control', 'no-store')
  async models(@Req() req: Session) {
    return { ...(await this.library.list()), admin: isMesAdmin(this.config, req.user.sub) };
  }

  @UseGuards(AdminGuard)
  @Get('machines')
  @Header('Cache-Control', 'no-store')
  list(@Req() req: Session) {
    return this.service.list(isMesAdmin(this.config, req.user.sub));
  }
}

@Controller('vision-config')
@UseGuards(AdminGuard)
export class ConfigAdminController {
  constructor(
    private readonly service: VisionConfigService,
    private readonly library: ModelLibraryService,
  ) {}

  @Post('models/preview')
  @Header('Cache-Control', 'no-store')
  preview(@Body() body: ModelSelection) {
    return this.library.preview(body);
  }

  @Post('models/restore')
  @Header('Cache-Control', 'no-store')
  restoreModel(@Req() req: Session, @Body() body: ModelSelection & { fingerprint: string; active: number }) {
    return this.library.restore(body, req.user.sub);
  }

  @Post('machines')
  @Header('Cache-Control', 'no-store')
  register(@Req() req: Session, @Body() input: { id: string }) {
    return this.service.register(input?.id, req.user.sub, false);
  }

  @Post(':id/rotate')
  @Header('Cache-Control', 'no-store')
  rotate(@Req() req: Session, @Param('id') id: string) {
    return this.service.register(id, req.user.sub, true);
  }

  @Post(':id/files')
  async upload(@Param('id') id: string, @Req() req: Request) {
    return this.service.upload(id, await readUpload(req));
  }

  @Post(':id/versions')
  submit(@Param('id') id: string, @Body() draft: Draft, @Req() req: Session) {
    return this.service.submit(id, draft?.files, req.user.sub, draft?.note);
  }

  @Get(':id/versions/:version')
  manifest(@Param('id') id: string, @Param('version', ParseIntPipe) version: number) {
    return this.service.manifest(id, version);
  }

  @Get(':id/versions/:version/blobs/:hash')
  async download(
    @Param('id') id: string,
    @Param('version', ParseIntPipe) version: number,
    @Param('hash') hash: string,
  ) {
    return new StreamableFile(await this.service.download(id, hash, version));
  }

  @Post(':id/versions/:version/:action')
  decide(
    @Param('id') id: string,
    @Param('version', ParseIntPipe) version: number,
    @Param('action') action: string,
    @Body() input: { active: number | null; target?: string },
    @Req() req: Session,
  ) {
    return this.service.decide(id, version, action, req.user.sub, input);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([ConfigStation])],
  controllers: [StationController, ConfigOverviewController, ConfigAdminController],
  providers: [VisionConfigService, ModelLibraryService, StationGuard, AdminGuard],
})
export class VisionConfigModule {}
