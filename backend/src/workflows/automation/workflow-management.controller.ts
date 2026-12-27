import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { SupabaseAuthGuard } from '../../common/guards/supabase-auth.guard';
import { WorkflowManagementService } from './workflow-management.service';

@Controller('workflows/manage')
@UseGuards(SupabaseAuthGuard)
export class WorkflowManagementController {
  constructor(private readonly management: WorkflowManagementService) {}

  @Post()
  async handle(@Body() body: Record<string, any>, @Req() req: { user?: { id?: string } }) {
    if (!req.user?.id) return { success: false, error: 'Unauthorized' };
    try {
      return await this.management.handle(req.user.id, body);
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
}
