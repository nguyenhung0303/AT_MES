import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private config: ConfigService) {}

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const admins = (this.config.get<string>('ADMIN_USERS') ?? 'admin_dev')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (!admins.includes(String(req.user?.sub ?? '').toLowerCase())) throw new ForbiddenException();
    return true;
  }
}