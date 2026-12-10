import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { AuditLog } from './audit-log.entity';

const TABLE = 'dbo.CCD';
const OFFSET = 450; // 7h30, khớp với trang thống kê
const WORK_DATE = `CAST(DATEADD(MINUTE, -${OFFSET}, UpdatedAt) AS date)`;
const SHIFT_EXPR = `CASE WHEN DATEPART(HOUR, DATEADD(MINUTE, -${OFFSET}, UpdatedAt)) < 12 THEN 1 ELSE 2 END`;

export interface Filter {
  product?: string; from?: string; to?: string; shift?: number;
  result?: string; defectCode?: string; keyword?: string;
}

const like = (s: string) => `%${s.replace(/[\[%_]/g, '[$&]')}%`;

@Injectable()
export class AdminService {
  constructor(
    @InjectDataSource('vision') private ds: DataSource,
    @InjectRepository(AuditLog) private audit: Repository<AuditLog>,
  ) {}

  private log(username: string, action: string, detail: unknown) {
    return this.audit.save(this.audit.create({ username, action, detail: JSON.stringify(detail) }));
  }

  private build(f: Filter) {
    const params: (string | number)[] = [];
    const c: string[] = [];
    const add = (v: string | number) => { params.push(v); return `@${params.length - 1}`; };

    if (f.product) c.push(`Product = ${add(f.product)}`);
    if (f.from) c.push(`${WORK_DATE} >= CAST(${add(f.from)} AS date)`);
    if (f.to) c.push(`${WORK_DATE} <= CAST(${add(f.to)} AS date)`);
    if (f.shift === 1 || f.shift === 2) c.push(`${SHIFT_EXPR} = ${f.shift}`);
    if (f.result === 'PASS' || f.result === 'FAIL') c.push(`UPPER(Result) = ${add(f.result)}`);
    if (f.defectCode) c.push(`DefectCode = ${add(f.defectCode)}`);
    if (f.keyword) {
      const p = add(like(f.keyword));
      c.push(`(SN LIKE ${p} OR SN1 LIKE ${p} OR SN2 LIKE ${p} OR SN3 LIKE ${p})`);
    }
    return { where: c.length ? `WHERE ${c.join(' AND ')}` : '', params };
  }

  async list(f: Filter, page: number, pageSize: number) {
    const { where, params } = this.build(f);
    const size = Math.min(Math.max(pageSize || 20, 1), 200);
    const offset = (Math.max(page || 1, 1) - 1) * size;
    const [count, items] = await Promise.all([
      this.ds.query(`SELECT COUNT(*) AS total FROM ${TABLE} ${where}`, params),
      this.ds.query(
        `SELECT Id, Product, SN, SN1, SN2, SN3, Result, DefectCode,
                CONVERT(varchar(19), UpdatedAt, 120) AS UpdatedAt,
                CONVERT(varchar(10), ${WORK_DATE}, 120) AS WorkDate,
                ${SHIFT_EXPR} AS Shift
         FROM ${TABLE} ${where}
         ORDER BY UpdatedAt DESC, Id DESC
         OFFSET ${offset} ROWS FETCH NEXT ${size} ROWS ONLY`,
        params,
      ),
    ]);
    return { total: count[0].total as number, items };
  }

  async update(id: number, dto: Record<string, unknown>, user: string) {
    const old = (await this.ds.query(`SELECT * FROM ${TABLE} WHERE Id = @0`, [id]))[0];
    if (!old) throw new NotFoundException('Không tìm thấy dòng dữ liệu');

    const sets: string[] = [];
    const params: (string | number | null)[] = [];
    const set = (col: string, v: string | null, cast = '') => {
      params.push(v);
      sets.push(`${col} = ${cast ? `CAST(@${params.length - 1} AS ${cast})` : `@${params.length - 1}`}`);
    };
    const text = (v: unknown, max: number) => {
      const s = String(v ?? '').trim();
      if (s.length > max) throw new BadRequestException('Giá trị quá dài');
      return s || null;
    };

    if ('Product' in dto) {
      const p = text(dto.Product, 100);
      if (!p) throw new BadRequestException('Sản phẩm không được để trống');
      set('Product', p);
    }
    for (const col of ['SN', 'SN1', 'SN2', 'SN3']) {
      if (col in dto) set(col, text(dto[col], 100));
    }
    if ('Result' in dto) {
      const r = String(dto.Result ?? '').toUpperCase();
      if (r !== 'PASS' && r !== 'FAIL') throw new BadRequestException('Kết quả phải là PASS hoặc FAIL');
      set('Result', r);
      if (r === 'PASS' && !('DefectCode' in dto)) set('DefectCode', null); // PASS thì bỏ mã lỗi
    }
    if ('DefectCode' in dto) set('DefectCode', text(dto.DefectCode, 50));
    if ('UpdatedAt' in dto) {
      const t = String(dto.UpdatedAt ?? '');
      if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(t)) throw new BadRequestException('Thời gian không hợp lệ');
      set('UpdatedAt', t, 'datetime2');
    }
    if (!sets.length) throw new BadRequestException('Không có gì để cập nhật');

    params.push(id);
    await this.ds.query(`UPDATE ${TABLE} SET ${sets.join(', ')} WHERE Id = @${params.length - 1}`, params);
    const fresh = (await this.ds.query(`SELECT * FROM ${TABLE} WHERE Id = @0`, [id]))[0];
    await this.log(user, 'UPDATE', { id, before: old, after: fresh });
    return { updated: true };
  }

  async remove(id: number, user: string) {
    const old = (await this.ds.query(`SELECT * FROM ${TABLE} WHERE Id = @0`, [id]))[0];
    if (!old) throw new NotFoundException('Không tìm thấy dòng dữ liệu');
    await this.ds.query(`DELETE FROM ${TABLE} WHERE Id = @0`, [id]);
    await this.log(user, 'DELETE', { before: old });
    return { deleted: 1 };
  }

  // xóa hàng loạt theo bộ lọc; dryRun = chỉ đếm
    async removeByFilter(f: Filter, dryRun: boolean, user: string, limit?: number, newestFirst = true) {
    if (!f.from || !f.to) throw new BadRequestException('Bắt buộc chọn khoảng ngày để xóa hàng loạt');
    const { where, params } = this.build(f);
    const total = (await this.ds.query(`SELECT COUNT(*) AS n FROM ${TABLE} ${where}`, params))[0].n as number;
    const n = limit && limit > 0 ? Math.min(limit, total) : total;
    if (dryRun) return { count: n, total };
    if (n > 0) {
      const dir = newestFirst ? 'DESC' : 'ASC';
      await this.ds.query(
        `DELETE FROM ${TABLE} WHERE Id IN (
           SELECT TOP (${Math.floor(n)}) Id FROM ${TABLE} ${where} ORDER BY UpdatedAt ${dir}, Id ${dir}
         )`,
        params,
      );
      await this.log(user, 'DELETE_BY_FILTER', { filter: f, count: n, limit, newestFirst });
    }
    return { deleted: n };
  }

  history(limit = 100) {
    return this.audit.find({ order: { createdAt: 'DESC' }, take: Math.min(limit, 500) });
  }
}