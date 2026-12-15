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

  @Get('product-mappings')
  productMappings() {
    return this.service.listProductMappings();
  }

  @Get('station-mappings')
  stationMappings() {
    return this.service.listStationMappings();
  }

  @Get('model-overrides')
  modelOverrides() {
    return this.service.listModelOverrides();
  }

    @Get('last-updated')
  lastUpdated() {
    return this.service.lastUpdatedByProduct();
  }
  @Get('search')
  search(
    @Query('keyword') keyword?: string,
    @Query('product') product?: string,
    @Query('result') result?: string,
    @Query('defectCode') defectCode?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.service.search({
      keyword: keyword || undefined,
      product: product || undefined,
      result: result || undefined,
      defectCode: defectCode || undefined,
      from: from || undefined,
      to: to || undefined,
      page: Number(page) || 1,
      pageSize: Number(pageSize) || 20,
    });
  }
  @Get('stats')
  stats(
    @Query('from') from: string,
    @Query('to') to: string,
    @Query('product') product?: string,
    @Query('groupBy') groupBy: GroupBy = 'day',
  ) {
    return this.service.stats({
      from,
      to,
      product: product || undefined,
      groupBy,
    });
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