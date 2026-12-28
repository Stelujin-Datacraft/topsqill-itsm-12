import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { SupabaseAuthGuard } from '../common/guards/supabase-auth.guard';
import { CalculationsService } from './calculations.service';

@Controller('calculations')
@UseGuards(SupabaseAuthGuard)
export class CalculationsController {
  constructor(private readonly calculations: CalculationsService) {}

  @Post()
  async handle(@Body() body: Record<string, any>, @Req() req: { user?: { id?: string }; authHeader?: string }) {
    if (!req.user?.id) return { success: false, error: 'Unauthorized' };
    try {
      return await this.calculations.handle(req.user.id, body || {}, req.authHeader);
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
}
