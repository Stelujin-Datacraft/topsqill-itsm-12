import { Module } from '@nestjs/common';
import { CalculationsController } from './calculations.controller';
import { CalculationsService } from './calculations.service';

@Module({
  providers: [CalculationsService],
  controllers: [CalculationsController],
  exports: [CalculationsService],
})
export class CalculationsModule {}
