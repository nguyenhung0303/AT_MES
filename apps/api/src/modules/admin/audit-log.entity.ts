import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('audit_logs')
export class AuditLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 128 })
  username: string;

  @Column({ length: 50 })
  action: string; // UPDATE | DELETE | DELETE_BY_FILTER

  @Column({ type: 'text' })
  detail: string; // JSON

  @CreateDateColumn()
  createdAt: Date;
}