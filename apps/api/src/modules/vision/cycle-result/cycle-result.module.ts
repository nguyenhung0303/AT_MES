import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CycleResultController } from './cycle-result.controller';
import { CycleResult } from './cycle-result.entity';
import { CycleResultService } from './cycle-result.service';

@Module({
  imports: [TypeOrmModule.forFeature([CycleResult], 'vision')],
  controllers: [CycleResultController],
  providers: [CycleResultService],
})
export class CycleResultModule {}