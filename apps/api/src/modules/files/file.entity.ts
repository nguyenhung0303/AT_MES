import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('files')
export class FileEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 255 })
  originalName: string; // tên người dùng thấy

  @Column({ length: 100 })
  storedName: string; // tên thật trên ổ đĩa (UUID)

  @Column({ length: 150, nullable: true })
  mimeType: string;

  @Column({ type: 'int' })
  size: number; // byte

  @Column({ type: 'text', nullable: true })
  description?: string;

  @CreateDateColumn()
  createdAt: Date;
}