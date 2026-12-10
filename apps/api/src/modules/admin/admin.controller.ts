import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AdminGuard } from './admin.guard';
import { AdminService, type Filter } from './admin.service';

const toFilter = (q: Record<string, string | undefined>): Filter => ({
  product: q.product || undefined,
  from: q.from || undefined,
  to: q.to || undefined,
  shift: q.shift ? Number(q.shift) : undefined,
  result: q.result || undefined,
  defectCode: q.defectCode || undefined,
  keyword: q.keyword || undefined,
});

@UseGuards(AdminGuard)
@Controller('admin')
export class AdminController {
  constructor(private readonly service: AdminService) {}

  @Get('records')
  list(@Query() q: Record<string, string>) {
    return this.service.list(toFilter(q), Number(q.page) || 1, Number(q.pageSize) || 20);
  }

  @Patch('records/:id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: Record<string, unknown>, @Req() req: { user: { sub: string } }) {
    return this.service.update(id, dto, req.user.sub);
  }

  @Delete('records/:id')
  remove(@Param('id', ParseIntPipe) id: number, @Req() req: { user: { sub: string } }) {
    return this.service.remove(id, req.user.sub);
  }

  @Post('records/delete-by-filter')
  removeByFilter(
    @Body() body: { filter: Record<string, string>; dryRun?: boolean; limit?: number; newestFirst?: boolean },
    @Req() req: { user: { sub: string } },
  ) {
    return this.service.removeByFilter(
      toFilter(body.filter ?? {}), body.dryRun !== false, req.user.sub,
      body.limit ? Number(body.limit) : undefined, body.newestFirst !== false,
    );
  }

  @Get('audit')
  audit() {
    return this.service.history();
  }
}