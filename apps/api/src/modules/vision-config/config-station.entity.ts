import { Column, Entity, PrimaryColumn } from 'typeorm';

export interface ConfigFile {
  path: string;
  hash: string;
  size: number;
}
export interface Release {
  version: number;
  base: number | null;
  manifest: string;
  models: string[];
  count: number;
  bytes: number;
  note: string;
  by: string;
  created: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewer?: string;
  reviewed?: string;
  source?: string;
}
export interface Report {
  version: number | null;
  state: string;
  model: string;
  time: string;
}

@Entity('vision_config_stations')
export class ConfigStation {
  @PrimaryColumn({ length: 48 }) id: string;
  @Column({ type: 'varchar', length: 64, select: false }) keyHash: string;
  @Column({ type: 'int', nullable: true }) active: number | null;
  @Column({ type: 'int', default: 0 }) revision: number;
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) history: Release[];
  @Column({ type: 'jsonb', nullable: true }) report: Report | null;
  @Column({ type: 'varchar' }) registeredBy: string;
  @Column({ type: 'timestamptz' }) registeredAt: Date;
}
