import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity({ name: 'CCD', schema: 'dbo' })
export class CycleResult {
  @PrimaryColumn() Id: number;
  @Column({ nullable: true }) Product: string;
  @Column({ nullable: true }) SN: string;
  @Column({ nullable: true }) SN1: string;
  @Column({ nullable: true }) SN2: string;
  @Column({ nullable: true }) SN3: string;
  @Column({ nullable: true }) Result: string;
  @Column({ nullable: true }) DefectCode: string;
  @Column({ type: 'datetime2', nullable: true }) UpdatedAt: Date;
}