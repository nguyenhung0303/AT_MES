import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('product_model_overrides')
export class ProductModelOverride {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 150 })
  model: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  productName: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  stationName: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
