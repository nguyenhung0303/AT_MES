import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

export interface MachineTable {
  schema: string;
  table: string;
  rows: number;
  columns: string[];
  lastUpdated: string | null;
}

@Injectable()
export class MachineService {
  constructor(@InjectDataSource('vision') private ds: DataSource) {}

  async listTables(): Promise<MachineTable[]> {
    const tables: { schema: string; table: string; rows: number }[] = await this.ds.query(`
      SELECT s.name AS [schema], t.name AS [table], SUM(p.rows) AS [rows]
      FROM sys.tables t
      JOIN sys.schemas s ON s.schema_id = t.schema_id
      JOIN sys.partitions p ON p.object_id = t.object_id AND p.index_id IN (0, 1)
      GROUP BY s.name, t.name
      ORDER BY t.name`);

    const cols: { schema: string; table: string; col: string }[] = await this.ds.query(`
      SELECT TABLE_SCHEMA AS [schema], TABLE_NAME AS [table], COLUMN_NAME AS col
      FROM INFORMATION_SCHEMA.COLUMNS
      ORDER BY TABLE_NAME, ORDINAL_POSITION`);

    const q = (n: string) => `[${n.replace(/]/g, ']]')}]`;

    return Promise.all(
      tables.map(async (t) => {
        const columns = cols
          .filter((c) => c.schema === t.schema && c.table === t.table)
          .map((c) => c.col);

        let lastUpdated: string | null = null;
        if (columns.includes('UpdatedAt')) {
          const r = await this.ds.query(
            `SELECT MAX(UpdatedAt) AS last FROM ${q(t.schema)}.${q(t.table)}`,
          );
          lastUpdated = r[0]?.last ? new Date(r[0].last).toISOString() : null;
        }
        return { ...t, rows: Number(t.rows), columns, lastUpdated };
      }),
    );
  }
}