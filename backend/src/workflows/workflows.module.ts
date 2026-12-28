import { Module, forwardRef } from '@nestjs/common';
import { WorkflowsService } from './workflows.service';
import { WorkflowsController } from './workflows.controller';
import { WorkflowExecutorService } from './workflow-executor.service';
import { NestjsWorkflowEngineService } from './engine/nestjs-workflow-engine.service';
import { QueueModule } from '../queue/queue.module';
import { EmailModule } from '../email/email.module';
import { WorkflowManagementService } from './automation/workflow-management.service';
import { WorkflowManagementController } from './automation/workflow-management.controller';
import { VisModule } from '../vis/vis.module';

@Module({
  imports: [forwardRef(() => QueueModule), EmailModule, VisModule],
  providers: [WorkflowsService, WorkflowExecutorService, NestjsWorkflowEngineService, WorkflowManagementService],
  controllers: [WorkflowsController, WorkflowManagementController],
  exports: [WorkflowsService],
})
export class WorkflowsModule {}
