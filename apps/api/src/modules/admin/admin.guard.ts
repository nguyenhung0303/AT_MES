import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export function isMesAdmin(config: ConfigService, username: string | undefined): boolean {
  const admins = (config.get<string>('ADMIN_USERS') ?? 'admin_dev')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return admins.includes(String(username ?? '').toLowerCase());
}

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private config: ConfigService) {}

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    if (!isMesAdmin(this.config, req.user?.sub)) throw new ForbiddenException();
    return true;
  }
}
