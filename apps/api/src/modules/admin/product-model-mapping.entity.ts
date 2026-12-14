import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('product_model_mappings')
export class ProductModelMapping {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 100 })
  matchText: string;

  @Column({ length: 100 })
  productName: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
