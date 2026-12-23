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
  Logger,
  OnModuleInit,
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

import { hashPassword, matchesPassword, validPassword } from './vision-password';

type Login = { card: string; password: string; code?: string; newPassword?: string };

const initialCards = new Set(['33', 'V1060530']);
const retiredCards = new Set(['030302', '03032002']);

type AccountAction = {
  id: string;
  revision: number;
  action: 'edit' | 'password' | 'lock' | 'unlock' | 'disableOtp' | 'delete';
  name?: string;
  card?: string;
  password?: string;
};
type Enrollment = {
  card: string;
  name: string;
  create?: boolean;
  otpExempt?: boolean;
  password?: string;
  id?: string;
  revision?: number;
};
const displayName = (value: unknown) => {
  const name = typeof value === 'string' ? value.trim() : '';
  return name.length <= 64 && !/[:\x00-\x1f\x7f-\x9f]/.test(name) ? name : '';
};

type State = {
  deleted?: boolean;
  cardCipher?: string;
  suspended?: boolean;
  seededFrom?: string;
  otpExempt?: boolean;
  passwordHash?: string;
  name: string;
  by: string;
  updated: string;
  active: boolean;
  cardOnly?: boolean;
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
export class VisionOtpService implements OnModuleInit {
  constructor(
    @InjectRepository(OtpAccount) private readonly repo: Repository<OtpAccount>,
    private readonly config: ConfigService,
  ) {}

  // Existing revocations and password hashes survive a restart.
  async onModuleInit() {
    try {
      const key = await this.key(true);
      const accounts = await this.repo.find();
      for (const card of initialCards) {
        const id = this.cardId(key, card);
        if (accounts.some((row) => row.state.seededFrom === id)) continue;
        const account = await this.repo.findOneBy({ id });
        const cardCipher = this.seal(key, 'card/' + id, card);
        if (account) {
          // Mark the original account once, preserving any administrator changes.
          await this.update(account, { ...account.state, cardCipher, seededFrom: id });
          continue;
        }
        await this.repo.insert({
          id,
          revision: 0,
          state: {
            cardCipher,
            seededFrom: id,
            name: 'Thẻ ' + card,
            by: 'AT MES',
            updated: new Date().toISOString(),
            active: true,
            otpExempt: true,
            secret: '',
            pendingUntil: 0,
            enrollment: '',
            lastStep: -1,
            failures: 0,
            lockedUntil: 0,
          },
        });
      }
      for (const card of retiredCards) {
        const account = await this.repo.findOneBy({ id: this.cardId(key, card) });
        if (account && (account.state.active || account.state.enrollment)) {
          await this.revoke({ id: account.id, revision: account.revision }, 'AT MES');
        }
      }
    } catch {
      Logger.error('Không thể khởi tạo tài khoản VISION. Kiểm tra cơ sở dữ liệu và khóa OTP.', 'VisionOtp');
    }
  }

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
  private unseal(key: Buffer, id: string, sealed: string) {
    try {
      const data = Buffer.from(sealed, 'base64');
      const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
      decipher.setAAD(Buffer.from(id));
      decipher.setAuthTag(data.subarray(-16));
      return Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()]).toString('ascii');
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
  private async passwordForAdmin(value: unknown) {
    if (value === '1') return undefined;
    if (!validPassword(value))
      throw new BadRequestException('Mật khẩu không được để trống hoặc dài quá 256 ký tự.');
    return hashPassword(value);
  }

  async manage(input: AccountAction, by: string) {
    if (!validId(input?.id)) throw new BadRequestException();
    const row = await this.repo.findOneBy({ id: input.id });
    if (!row || row.state.deleted || row.revision !== input.revision)
      throw new ConflictException('Tài khoản vừa thay đổi. Hãy làm mới danh sách.');
    const state: State = { ...row.state, by, updated: new Date().toISOString() };
    if (state.cardOnly) throw new BadRequestException('Thẻ cũ đã ngừng sử dụng.');
    if (input.action === 'password' || (input.action === 'edit' && input.password !== undefined)) {
      state.passwordHash = await this.passwordForAdmin(input.password);
      state.failures = 0;
      state.lockedUntil = 0;
    }
    switch (input.action) {
      case 'delete':
        // Keep only a revision and seed marker so stale requests and bootstrap cannot restore access.
        await this.update(row, {
          deleted: true,
          seededFrom: state.seededFrom,
          by,
          updated: state.updated,
          active: false,
          name: '',
          secret: '',
          pendingUntil: 0,
          enrollment: '',
          lastStep: -1,
          failures: 0,
          lockedUntil: 0,
        });
        return { saved: true };
      case 'edit': {
        const name = displayName(input.name);
        if (!name) throw new BadRequestException('Tên không hợp lệ.');
        state.name = name;
        if (input.card !== undefined) {
          const key = await this.key();
          const card = cardText(input.card);
          if (!card || retiredCards.has(card))
            throw new BadRequestException('Mã thẻ không hợp lệ hoặc đã ngừng sử dụng.');
          const id = this.cardId(key, card);
          if (!state.cardCipher && id !== row.id)
            throw new BadRequestException('Hãy nhập đúng mã thẻ cũ và lưu trước khi đổi mã.');
          state.cardCipher = this.seal(key, 'card/' + id, card);
          if (id !== row.id) {
            if (await this.repo.findOneBy({ id })) throw new ConflictException('Mã thẻ đã tồn tại.');
            if (state.secret) state.secret = this.seal(key, id, this.unseal(key, row.id, state.secret));
            try {
              const changed = await this.repo.update(
                { id: row.id, revision: row.revision },
                { id, state, revision: row.revision + 1 },
              );
              if (changed.affected !== 1) throw new ConflictException('Hãy làm mới danh sách.');
            } catch (e) {
              if ((e as { code?: string }).code === '23505')
                throw new ConflictException('Mã thẻ đã tồn tại.');
              throw e;
            }
            return { saved: true };
          }
        }
        break;
      }
      case 'password':
        break;
      case 'disableOtp':
        if (state.suspended || state.otpExempt)
          throw new ConflictException('Hãy mở khóa tài khoản và làm mới danh sách.');
        state.otpExempt = true;
        state.active = true;
        state.secret = '';
        state.enrollment = '';
        state.pendingUntil = 0;
        state.lastStep = -1;
        break;
      case 'lock':
        state.suspended = true;
        break;
      case 'unlock':
        state.suspended = false;
        if (state.otpExempt) state.active = true;
        state.failures = 0;
        state.lockedUntil = 0;
        break;
      default:
        throw new BadRequestException();
    }
    await this.update(row, state);
    return { saved: true };
  }

  async list() {
    const key = await this.key(true);
    return (await this.repo.find())
      .filter(({ state }) => !state.cardOnly && !state.deleted)
      .map(({ id, state, revision }) => ({
        card: state.cardCipher ? this.unseal(key, 'card/' + id, state.cardCipher) : null,
        initialPassword: state.passwordHash === undefined,
        suspended: !!state.suspended,
        lockedUntil: state.lockedUntil,
        id,
        revision,
        name: state.name,
        by: state.by,
        updated: state.updated,
        otpExempt: !!state.otpExempt,
        status: state.suspended
          ? 'locked'
          : state.active
            ? 'active'
            : state.pendingUntil > Date.now()
              ? 'pending'
              : 'disabled',
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  }
  async enroll(input: Enrollment, by: string) {
    const card = cardText(input?.card);
    const name = displayName(input?.name);
    if (retiredCards.has(card)) throw new BadRequestException('Thẻ này không được cấp QR.');
    if (!card || !name) throw new BadRequestException('Nhập tên và mã thẻ hợp lệ.');
    const key = await this.key(true);
    const id = this.cardId(key, card);
    const account = await this.repo.findOneBy({ id });
    if (account?.state.deleted && input.create !== true)
      throw new ConflictException('Tài khoản đã bị xóa. Hãy tạo tài khoản mới.');
    if (input.create && account && !account.state.deleted)
      throw new ConflictException('Mã thẻ đã tồn tại. Hãy chọn tài khoản trong danh sách.');
    if (input.id !== undefined && (input.id !== id || !account || account.revision !== input.revision))
      throw new ConflictException('Sai thẻ hoặc dữ liệu vừa thay đổi. Hãy làm mới danh sách.');
    if (account?.state.suspended) throw new ConflictException('Hãy mở khóa tài khoản trước.');
    if (account?.state.cardOnly) throw new ConflictException('Thẻ nội bộ được quản lý riêng trên server.');
    if (account?.state.otpExempt && input.id !== id)
      throw new BadRequestException('Bật OTP từ danh sách tài khoản.');
    if (account?.state.active && !account.state.otpExempt)
      throw new ConflictException('Thẻ đã được cấp OTP. Thu hồi mã cũ trước khi cấp lại.');
    const skipOtp =
      input.create === true && input.otpExempt === true && (!account || account.state.deleted === true);
    const secret = new Secret({ size: 20 });
    const state: State = {
      name,
      by,
      updated: new Date().toISOString(),
      active: skipOtp,
      otpExempt: skipOtp,
      seededFrom: account?.state.seededFrom,
      cardCipher: this.seal(key, 'card/' + id, card),
      passwordHash:
        input.create && input.password !== undefined
          ? await this.passwordForAdmin(input.password)
          : account?.state.passwordHash,
      secret: skipOtp ? '' : this.seal(key, id, secret.base32),
      pendingUntil: skipOtp ? 0 : Date.now() + 300000,
      enrollment: skipOtp ? '' : randomUUID(),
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
    if (skipOtp) return { saved: true };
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
    if (!account || account.state.deleted || account.revision !== input.revision)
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
      account.state.deleted ||
      account.state.suspended ||
      account.state.active ||
      account.state.by !== by ||
      account.state.pendingUntil <= Date.now() ||
      !input.enrollment ||
      account.state.enrollment !== input.enrollment
    )
      throw new ConflictException('Mã QR đã hết hạn hoặc đã thay đổi. Hãy cấp lại.');
    return this.consume(account, await this.key(), input.code, true);
  }
  async verify(input: Login) {
    const card = cardText(input?.card);
    if (!card || retiredCards.has(card) || !validPassword(input.password)) throw new UnauthorizedException();
    if (
      input.newPassword !== undefined &&
      (!validPassword(input.newPassword) || input.newPassword === input.password)
    ) {
      throw new BadRequestException('Mật khẩu mới không được để trống và phải khác mật khẩu hiện tại.');
    }
    const key = await this.key();
    const account = await this.repo.findOneBy({ id: this.cardId(key, card) });
    if (
      !account?.state.active ||
      account.state.deleted ||
      account.state.suspended ||
      account.state.cardOnly ||
      (!account.state.otpExempt && !validCode(input.code))
    )
      throw new UnauthorizedException();
    return this.consume(account, key, input.code ?? '', false, input);
  }
  private async consume(account: OtpAccount, key: Buffer, code: string, activate: boolean, login?: Login) {
    const state = account.state;
    const timestamp = Date.now();
    if (state.lockedUntil > timestamp) throw throttled();
    let lastStep = state.lastStep;
    let validOtp = false;
    if (state.otpExempt && login && !activate) {
      validOtp = true;
    } else {
      const otp = this.otp(Secret.fromBase32(this.unseal(key, account.id, state.secret)), state.name);
      const delta = otp.validate({ token: code, timestamp, window: 1, afterCounter: state.lastStep });
      if (delta !== null) {
        lastStep = otp.counter({ timestamp }) + delta;
        validOtp = true;
      }
    }
    // Validate the factors together. The atomic revision check below also protects password changes.
    const accepted = activate || (login && (await matchesPassword(login.password, state.passwordHash)));
    if (!validOtp || !accepted) {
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
    const change = login?.newPassword;
    const passwordUpdate = change === undefined ? {} : { passwordHash: await hashPassword(change) };
    // The revision check also serializes simultaneous logins on different CCDs.
    await this.update(account, {
      ...state,
      ...passwordUpdate,
      cardCipher:
        state.cardCipher ?? (login ? this.seal(key, 'card/' + account.id, cardText(login.card)) : undefined),
      active: true,
      pendingUntil: 0,
      enrollment: '',
      updated: activate || change !== undefined ? new Date(timestamp).toISOString() : state.updated,
      lastStep,
      failures: 0,
      lockedUntil: 0,
    });
    if (activate) return { verified: true };
    return {
      verified: true,
      name: state.name,
      mode: state.otpExempt ? 'password' : 'password-otp',
      passwordChanged: change !== undefined,
    };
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
  @Post('manage')
  @UseGuards(AdminGuard)
  @Header('Cache-Control', 'no-store')
  manage(@Body() body: AccountAction, @Req() req: Session) {
    return this.service.manage(body, req.user.sub);
  }
  @Post('enroll')
  @UseGuards(AdminGuard)
  @Header('Cache-Control', 'no-store')
  enroll(@Body() body: Enrollment, @Req() req: Session) {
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
  @Post('login')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  verify(@Body() body: Login) {
    return this.service.verify(body);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([OtpAccount])],
  controllers: [VisionOtpController],
  providers: [VisionOtpService, OtpTransportGuard, AdminGuard],
})
export class VisionOtpModule {}
