import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { CycleResult } from './cycle-result.entity';
import { ProductModelMapping } from '../../admin/product-model-mapping.entity';
import { ProductStationMapping } from '../../admin/product-station-mapping.entity';
import { ProductModelOverride } from '../../admin/product-model-override.entity';

export type GroupBy = 'day' | 'week' | 'month';

const TABLE = 'dbo.CCD'; // đổi tên bảng ở một chỗ duy nhất
const SHIFT_OFFSET_MIN = 450; // 7h30, mốc bắt đầu ngày làm việc
// Chuỗi SQL dùng chung
const WORK_DATE = `CAST(DATEADD(MINUTE, -${SHIFT_OFFSET_MIN}, UpdatedAt) AS date)`;
const SHIFT_EXPR = `CASE WHEN DATEPART(HOUR, DATEADD(MINUTE, -${SHIFT_OFFSET_MIN}, UpdatedAt)) < 12 THEN 1 ELSE 2 END`;

@Injectable()
export class CycleResultService {
  constructor(
    @InjectRepository(CycleResult, 'vision') private repo: Repository<CycleResult>,
    @InjectDataSource('vision') private ds: DataSource,
    @InjectRepository(ProductModelMapping) private productMappings: Repository<ProductModelMapping>,
    @InjectRepository(ProductStationMapping) private stationMappings: Repository<ProductStationMapping>,
    @InjectRepository(ProductModelOverride) private modelOverrides: Repository<ProductModelOverride>,
  ) {}

  listProductMappings() {
    return this.productMappings.find({ order: { createdAt: 'ASC', id: 'ASC' } });
  }

  listStationMappings() {
    return this.stationMappings.find({ order: { createdAt: 'ASC', id: 'ASC' } });
  }

  listModelOverrides() {
    return this.modelOverrides.find({ order: { model: 'ASC' } });
  }

  findLatest(limit = 50) {
    return this.repo.find({ order: { UpdatedAt: 'DESC' }, take: limit });
  }

  listProducts() {
    return this.ds.query(
      `SELECT DISTINCT Product AS product FROM ${TABLE} WHERE Product IS NOT NULL ORDER BY Product`,
    );
  }

  async stats(q: { from: string; to: string; product?: string; groupBy: GroupBy }) {
    const params: string[] = [q.from, q.to];
    let where = `WHERE WorkDate >= CAST(@0 AS date) AND WorkDate <= CAST(@1 AS date)`;
    if (q.product) {
      params.push(q.product);
      where += ` AND Product = @${params.length - 1}`;
    }

     const base = `WITH b AS (
      SELECT Product, DefectCode,
        CASE WHEN UPPER(Result) = 'PASS' THEN 1 ELSE 0 END AS isPass,
        ${WORK_DATE} AS WorkDate,
        ${SHIFT_EXPR} AS Shift
      FROM ${TABLE}
      WHERE Result IS NOT NULL AND UpdatedAt IS NOT NULL
    )`;

    const bucket = {
      day: `WorkDate`,
      week: `DATEADD(DAY, -(DATEDIFF(DAY, '19000101', WorkDate) % 7), WorkDate)`,
      month: `DATEFROMPARTS(YEAR(WorkDate), MONTH(WorkDate), 1)`,
    }[q.groupBy];

    const [summary, byProduct, trend, byShift, defects] = await Promise.all([
      this.ds.query(
        `${base} SELECT COUNT(*) AS total, ISNULL(SUM(isPass),0) AS pass, COUNT(*) - ISNULL(SUM(isPass),0) AS fail
         FROM b ${where}`, params),
      this.ds.query(
        `${base} SELECT ISNULL(Product,'(không rõ)') AS product, COUNT(*) AS total, SUM(isPass) AS pass, COUNT(*) - SUM(isPass) AS fail
         FROM b ${where} GROUP BY Product ORDER BY COUNT(*) DESC`, params),
      this.ds.query(
        `${base} SELECT CONVERT(varchar(10), ${bucket}, 120) AS bucket, COUNT(*) AS total, SUM(isPass) AS pass, COUNT(*) - SUM(isPass) AS fail
         FROM b ${where} GROUP BY ${bucket} ORDER BY ${bucket}`, params),
      this.ds.query(
        `${base} SELECT CONVERT(varchar(10), WorkDate, 120) AS workDate, Shift AS shift, COUNT(*) AS total, SUM(isPass) AS pass, COUNT(*) - SUM(isPass) AS fail
         FROM b ${where} GROUP BY WorkDate, Shift ORDER BY WorkDate, Shift`, params),
      this.ds.query(
        `${base} SELECT ISNULL(DefectCode,'(không mã)') AS defectCode, COUNT(*) AS count
         FROM b ${where} AND isPass = 0 GROUP BY DefectCode ORDER BY COUNT(*) DESC`, params),
    ]);

    return { summary: summary[0], byProduct, trend, byShift, defects };
  }
   
    // Chi tiết các lượt kiểm của 1 ngày làm việc (7h30 hôm đó đến 7h30 hôm sau)
  detailByDay(date: string, shift?: number, product?: string, result?: string) {
    const params: (string | number)[] = [date];
    let where = `WHERE ${WORK_DATE} = CAST(@0 AS date)`;

    if (shift === 1 || shift === 2) {
      where += ` AND ${SHIFT_EXPR} = ${shift}`;
    }
    if (product) {
      params.push(product);
      where += ` AND Product = @${params.length - 1}`;
    }
    if (result === 'PASS' || result === 'FAIL') {
      params.push(result);
      where += ` AND UPPER(Result) = @${params.length - 1}`;
    }

    return this.ds.query(
      `SELECT TOP 2000 Id, Product, SN, Result, DefectCode,
         CONVERT(varchar(19), UpdatedAt, 120) AS UpdatedAt,
         ${SHIFT_EXPR} AS Shift
       FROM ${TABLE} ${where}
       ORDER BY UpdatedAt DESC`,
      params,
    );
  }
    async search(q: {
    keyword?: string; product?: string; result?: string; defectCode?: string;
    from?: string; to?: string; page: number; pageSize: number;
  }) {
    const params: (string | number)[] = [];
    const conds: string[] = [];
    const add = (v: string | number) => { params.push(v); return `@${params.length - 1}`; };

    if (q.keyword) {
      // escape ký tự đặc biệt của LIKE
      const p = add(`%${q.keyword.replace(/[\[%_]/g, '[$&]')}%`);
      conds.push(`(SN LIKE ${p} OR SN1 LIKE ${p} OR SN2 LIKE ${p} OR SN3 LIKE ${p} OR Product LIKE ${p})`);
    }
    if (q.product) conds.push(`Product = ${add(q.product)}`);
    if (q.result === 'PASS' || q.result === 'FAIL') conds.push(`UPPER(Result) = ${add(q.result)}`);
    if (q.defectCode) conds.push(`DefectCode LIKE ${add(`%${q.defectCode.replace(/[\[%_]/g, '[$&]')}%`)}`);
    if (q.from) conds.push(`UpdatedAt >= CAST(${add(q.from)} AS date)`);
    if (q.to) conds.push(`UpdatedAt < DATEADD(DAY, 1, CAST(${add(q.to)} AS date))`);

    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const pageSize = Math.min(Math.max(q.pageSize || 20, 1), 200);
    const offset = (Math.max(q.page || 1, 1) - 1) * pageSize;

    const [count, items] = await Promise.all([
      this.ds.query(`SELECT COUNT(*) AS total FROM ${TABLE} ${where}`, params),
      this.ds.query(
        `SELECT Id, Product, SN, SN1, SN2, SN3, Result, DefectCode,
                CONVERT(varchar(19), UpdatedAt, 120) AS UpdatedAt
         FROM ${TABLE} ${where}
         ORDER BY UpdatedAt DESC, Id DESC
         OFFSET ${offset} ROWS FETCH NEXT ${pageSize} ROWS ONLY`,
        params,
      ),
    ]);
    return { total: count[0].total as number, items };
  }
    // Thời điểm kiểm gần nhất của từng sản phẩm (không phụ thuộc khoảng ngày)
  lastUpdatedByProduct() {
    return this.ds.query(
      `SELECT Product AS product, CONVERT(varchar(19), MAX(UpdatedAt), 120) AS lastUpdated
       FROM ${TABLE} WHERE Product IS NOT NULL GROUP BY Product`,
    );
  }
}
