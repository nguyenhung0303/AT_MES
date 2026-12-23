import {
  BadRequestException,
  Body,
  CanActivate,
  ConflictException,
  Controller,
  ExecutionContext,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  HttpException,
  Injectable,
  Module,
  Post,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { Column, Entity, PrimaryColumn, Repository } from 'typeorm';
import type { Request } from 'express';
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { Secret, TOTP } from 'otpauth';
import { AdminGuard } from '../admin/admin.guard';
import { Public } from '../auth/public.decorator';

type State = {
  name: string;
  by: string;
  updated: string;
  active: boolean;
  secret: string;
  pendingUntil: number;
  enrollment: string;
  lastStep: number;
  failures: number;
  lockedUntil: number;
};
type Session = Request & { user: { sub: string } };
const validId = (id: unknown): id is string => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id);
const validCode = (code: unknown): code is string => typeof code === 'string' && /^[0-9]{6}$/.test(code);
const cardText = (card: unknown) =>
  typeof card === 'string' && /^[a-zA-Z0-9]{1,48}$/.test(card) ? card.toUpperCase() : '';
const unavailable = () => new ServiceUnavailableException('Không đọc được khóa bảo vệ OTP của server.');
const throttled = () => new HttpException('Đã thử sai nhiều lần. Vui lòng đợi một phút.', 429);

@Entity('vision_otp_accounts')
export class OtpAccount {
  @PrimaryColumn({ length: 64 }) id: string;
  @Column({ type: 'int', default: 0 }) revision: number;
  @Column({ type: 'jsonb' }) state: State;
}

@Injectable()
class OtpTransportGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<Request>();
    // The production API is private. Both nginx listeners overwrite the client header.
    const proto = req.headers['x-forwarded-proto'];
    const lanHttp = proto === 'http' && this.config.get<string>('VISION_OTP_ALLOW_HTTP') === 'true';
    if (!req.secure && proto !== 'https' && !lanHttp)
      throw new ForbiddenException('Vui lòng sử dụng HTTPS để quản lý OTP.');
    return true;
  }
}

@Injectable()
export class VisionOtpService {
  constructor(
    @InjectRepository(OtpAccount) private readonly repo: Repository<OtpAccount>,
    private readonly config: ConfigService,
  ) {}

  // Named Docker volume, separate from PostgreSQL, VisionIncoming and VisionHistory.
  // Never substitute a new key for an existing collection if a mount disappears.
  private async key(create = false) {
    const path = this.config.get<string>('VISION_OTP_KEY_FILE');
    if (!path) throw unavailable();
    try {
      if (create) {
        try {
          await readFile(path);
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== 'ENOENT' || (await this.repo.count()) !== 0)
            throw unavailable();
          try {
            await writeFile(path, randomBytes(32), { flag: 'wx', mode: 0o600 });
          } catch (err) {
            if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
          }
        }
      }
      const key = await readFile(path);
      if (key.length !== 32) throw unavailable();
      return key;
    } catch {
      throw unavailable();
    }
  }

  private cardId(key: Buffer, card: string) {
    return createHmac('sha256', key)
      .update('vision/card/' + card)
      .digest('hex');
  }
  private seal(key: Buffer, id: string, secret: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(id));
    return Buffer.concat([iv, cipher.update(secret, 'ascii'), cipher.final(), cipher.getAuthTag()]).toString(
      'base64',
    );
  }
  private open(key: Buffer, id: string, sealed: string) {
    try {
      const data = Buffer.from(sealed, 'base64');
      const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
      decipher.setAAD(Buffer.from(id));
      decipher.setAuthTag(data.subarray(-16));
      return Secret.fromBase32(
        Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()]).toString('ascii'),
      );
    } catch {
      throw unavailable();
    }
  }
  private otp(secret: Secret, name: string) {
    return new TOTP({ issuer: 'VISION V3', label: name, algorithm: 'SHA1', digits: 6, period: 30, secret });
  }
  private async update(account: OtpAccount, state: State) {
    const { id, revision } = account;
    const changed = await this.repo.update({ id, revision }, { state, revision: revision + 1 });
    if (changed.affected !== 1) throw new ConflictException('Dữ liệu OTP vừa thay đổi. Vui lòng thử lại.');
  }
  async list() {
    return (await this.repo.find())
      .map(({ id, state, revision }) => ({
        id,
        revision,
        name: state.name,
        by: state.by,
        updated: state.updated,
        status: state.active ? 'active' : state.pendingUntil > Date.now() ? 'pending' : 'disabled',
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  }
  async enroll(input: { card: string; name: string }, by: string) {
    const card = cardText(input?.card);
    const name = typeof input?.name === 'string' ? input.name.trim() : '';
    if (!card || !name || name.length > 64 || /[:\x00-\x1f]/.test(name))
      throw new BadRequestException('Nhập tên và mã thẻ hợp lệ.');
    const key = await this.key(true);
    const id = this.cardId(key, card);
    const account = await this.repo.findOneBy({ id });
    if (account?.state.active)
      throw new ConflictException('Thẻ đã được cấp OTP. Thu hồi mã cũ trước khi cấp lại.');
    const secret = new Secret({ size: 20 });
    const state: State = {
      name,
      by,
      updated: new Date().toISOString(),
      active: false,
      secret: this.seal(key, id, secret.base32),
      pendingUntil: Date.now() + 300000,
      enrollment: randomUUID(),
      lastStep: -1,
      failures: 0,
      lockedUntil: 0,
    };
    if (account) await this.update(account, state);
    else {
      try {
        await this.repo.insert({ id, revision: 0, state });
      } catch (e) {
        if ((e as { code?: string }).code === '23505') throw new ConflictException();
        throw e;
      }
    }
    return {
      id,
      enrollment: state.enrollment,
      uri: this.otp(secret, name).toString(),
      expires: state.pendingUntil,
    };
  }

  async revoke(input: { id: string; revision: number }, by: string) {
    if (!validId(input?.id)) throw new BadRequestException();
    const account = await this.repo.findOneBy({ id: input.id });
    if (!account || account.revision !== input.revision)
      throw new ConflictException('Hãy làm mới danh sách.');
    await this.update(account, {
      ...account.state,
      by,
      updated: new Date().toISOString(),
      active: false,
      secret: '',
      pendingUntil: 0,
      enrollment: '',
      lockedUntil: 0,
      failures: 0,
    });
    return { revoked: true };
  }

  async confirm(input: { id: string; enrollment: string; code: string }, by: string) {
    if (!validId(input?.id) || !validCode(input.code)) throw new BadRequestException('Cần mã gồm 6 số.');
    const account = await this.repo.findOneBy({ id: input.id });
    if (
      !account ||
      account.state.active ||
      account.state.by !== by ||
      account.state.pendingUntil <= Date.now() ||
      !input.enrollment ||
      account.state.enrollment !== input.enrollment
    )
      throw new ConflictException('Mã QR đã hết hạn hoặc đã thay đổi. Hãy cấp lại.');
    return this.consume(account, await this.key(), input.code, true);
  }
  async verify(input: { card: string; code: string }) {
    const card = cardText(input?.card);
    if (!card || !validCode(input.code)) throw new UnauthorizedException();
    const key = await this.key();
    const account = await this.repo.findOneBy({ id: this.cardId(key, card) });
    if (!account?.state.active) throw new UnauthorizedException();
    return this.consume(account, key, input.code, false);
  }
  private async consume(account: OtpAccount, key: Buffer, code: string, activate: boolean) {
    const state = account.state;
    const timestamp = Date.now();
    if (state.lockedUntil > timestamp) throw throttled();
    const otp = this.otp(this.open(key, account.id, state.secret), state.name);
    const delta = otp.validate({ token: code, timestamp, window: 1, afterCounter: state.lastStep });
    if (delta === null) {
      const block = state.failures >= 4;
      await this.update(account, {
        ...state,
        failures: block ? 0 : state.failures + 1,
        lockedUntil: block ? timestamp + 60000 : 0,
      });
      if (block) throw throttled();
      if (activate) throw new BadRequestException('Mã xác nhận chưa đúng. Kiểm tra đồng hồ điện thoại.');
      throw new UnauthorizedException();
    }
    // The revision check also serializes simultaneous logins on different CCDs.
    await this.update(account, {
      ...state,
      active: true,
      pendingUntil: 0,
      enrollment: '',
      updated: activate ? new Date(timestamp).toISOString() : state.updated,
      lastStep: otp.counter({ timestamp }) + delta,
      failures: 0,
      lockedUntil: 0,
    });
    return { verified: true };
  }
}

@Controller('vision-config/otp')
@UseGuards(OtpTransportGuard)
class VisionOtpController {
  constructor(private readonly service: VisionOtpService) {}
  @Get('accounts')
  @UseGuards(AdminGuard)
  @Header('Cache-Control', 'no-store')
  list() {
    return this.service.list();
  }
  @Post('enroll')
  @UseGuards(AdminGuard)
  @Header('Cache-Control', 'no-store')
  enroll(@Body() body: { card: string; name: string }, @Req() req: Session) {
    return this.service.enroll(body, req.user.sub);
  }
  @Post('confirm')
  @UseGuards(AdminGuard)
  @Header('Cache-Control', 'no-store')
  confirm(@Body() body: { id: string; enrollment: string; code: string }, @Req() req: Session) {
    return this.service.confirm(body, req.user.sub);
  }
  @Post('revoke')
  @UseGuards(AdminGuard)
  @Header('Cache-Control', 'no-store')
  revoke(@Body() body: { id: string; revision: number }, @Req() req: Session) {
    return this.service.revoke(body, req.user.sub);
  }
  @Public()
  @Post('verify')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  verify(@Body() body: { card: string; code: string }) {
    return this.service.verify(body);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([OtpAccount])],
  controllers: [VisionOtpController],
  providers: [VisionOtpService, OtpTransportGuard, AdminGuard],
})
export class VisionOtpModule {}
