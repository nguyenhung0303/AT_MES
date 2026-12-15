import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminController } from './admin.controller';
import { AdminGuard } from './admin.guard';
import { AdminService } from './admin.service';
import { AuditLog } from './audit-log.entity';
import { ProductModelMapping } from './product-model-mapping.entity';
import { ProductStationMapping } from './product-station-mapping.entity';
import { ProductModelOverride } from './product-model-override.entity';

@Module({
  imports: [TypeOrmModule.forFeature([AuditLog, ProductModelMapping, ProductStationMapping, ProductModelOverride])],
  controllers: [AdminController],
  providers: [AdminService, AdminGuard],
})
export class AdminModule {}