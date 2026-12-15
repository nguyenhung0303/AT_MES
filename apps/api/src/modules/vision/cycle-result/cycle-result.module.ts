import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CycleResultController } from './cycle-result.controller';
import { CycleResult } from './cycle-result.entity';
import { CycleResultService } from './cycle-result.service';
import { ProductModelMapping } from '../../admin/product-model-mapping.entity';
import { ProductStationMapping } from '../../admin/product-station-mapping.entity';
import { ProductModelOverride } from '../../admin/product-model-override.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([CycleResult], 'vision'),
    TypeOrmModule.forFeature([ProductModelMapping, ProductStationMapping, ProductModelOverride]),
  ],
  controllers: [CycleResultController],
  providers: [CycleResultService],
})
export class CycleResultModule {}