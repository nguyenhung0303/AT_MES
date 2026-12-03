import { Injectable, ServiceUnavailableException, UnauthorizedException, HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as sql from 'mssql';

const MAX_FAILS = 5;
const LOCK_MS = 5 * 60 * 1000;

@Injectable()
export class AuthService {
  // chống dò mật khẩu: khóa tạm 5 phút sau 5 lần sai
  private fails = new Map<string, { count: number; until: number }>();

  constructor(private config: ConfigService, private jwt: JwtService) {}

  async login(username: string, password: string) {
    const key = username.toLowerCase();
    const f = this.fails.get(key);
    if (f && f.until > Date.now()) {
      throw new HttpException('Tài khoản bị khóa tạm thời, thử lại sau vài phút', 429);
    }

    const pool = new sql.ConnectionPool({
      server: this.config.get<string>('VISION_DB_HOST')!,
      port: Number(this.config.get('VISION_DB_PORT')),
      database: this.config.get<string>('VISION_DB_NAME')!,
      user: username,
      password,
      options: { encrypt: false, trustServerCertificate: true },
      connectionTimeout: 8000,
    });

    try {
      await pool.connect();
    } catch (e: any) {
      if (e?.code === 'ELOGIN') {
        const cur = this.fails.get(key) ?? { count: 0, until: 0 };
        cur.count += 1;
        if (cur.count >= MAX_FAILS) { cur.until = Date.now() + LOCK_MS; cur.count = 0; }
        this.fails.set(key, cur);
        throw new UnauthorizedException('Sai tên đăng nhập hoặc mật khẩu');
      }
      throw new ServiceUnavailableException('Không kết nối được SQL Server');
    } finally {
      await pool.close().catch(() => undefined);
    }

    this.fails.delete(key);
    const token = await this.jwt.signAsync({ sub: username });
    return { token, username };
  }
}