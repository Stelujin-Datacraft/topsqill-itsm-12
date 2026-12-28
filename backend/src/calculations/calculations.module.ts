import { Module } from '@nestjs/common';
import { CalculationsController } from './calculations.controller';
import { CalculationQueueService } from './calculation-queue.service';
import { CalculationsService } from './calculations.service';

@Module({
  providers: [CalculationsService, CalculationQueueService],
  controllers: [CalculationsController],
  exports: [CalculationsService],
})
export class CalculationsModule {}
