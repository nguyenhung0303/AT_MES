import { Controller, Get, Query } from '@nestjs/common';
import { CycleResultService, type GroupBy } from './cycle-result.service';

@Controller('cycle-results')
export class CycleResultController {
  constructor(private readonly service: CycleResultService) {}

  @Get()
  findLatest(@Query('limit') limit?: string) {
    return this.service.findLatest(limit ? Number(limit) : 50);
  }

  @Get('products')
  products() {
    return this.service.listProducts();
  }

  @Get('stats')
  stats(
    @Query('from') from: string,
    @Query('to') to: string,
    @Query('product') product?: string,
    @Query('groupBy') groupBy: GroupBy = 'day',
  ) {
    return this.service.stats({ from, to, product: product || undefined, groupBy });
  }
    @Get('detail')
  detail(
    @Query('date') date: string,
    @Query('shift') shift?: string,
    @Query('product') product?: string,
    @Query('result') result?: string,
  ) {
    return this.service.detailByDay(
      date,
      shift ? Number(shift) : undefined,
      product || undefined,
      result || undefined,
    );
  }
}