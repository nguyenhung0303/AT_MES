import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('product_station_mappings')
export class ProductStationMapping {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 100 })
  matchText: string;

  @Column({ length: 100 })
  stationName: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
