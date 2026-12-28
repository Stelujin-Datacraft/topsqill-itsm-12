import { Module } from '@nestjs/common';
import { FormApiService } from './form-api.service';
import { FormApiGuard } from './form-api.guard';
import { FormApiController } from './form-api.controller';

@Module({
  providers: [FormApiService, FormApiGuard],
  controllers: [FormApiController],
})
export class FormApiModule {}
