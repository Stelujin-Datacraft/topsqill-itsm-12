import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { VisAccessGuard, VisCallerParam, type VisCaller } from '../security/vis-caller';
import { CatalogueService } from './catalogue.service';

/** Tools that can be connected from the Integration Studio catalogue. Saved sign-ins are never returned. */
@UseGuards(VisAccessGuard)
@Controller('vis')
export class CatalogueController {
  constructor(private readonly catalogue: CatalogueService) {}

  @Get('catalogue')
  tools() {
    return this.catalogue.tools();
  }

  @Post('catalogue/:tool/connect')
  connect(
    @VisCallerParam() caller: VisCaller,
    @Param('tool') tool: string,
    @Body() body: { name?: string; list?: string; values?: Record<string, string> },
  ) {
    return this.catalogue.connect(tool, body, caller);
  }

  @Post('connections/:id/sign-in')
  updateSignIn(@VisCallerParam() caller: VisCaller, @Param('id') id: string, @Body() body: { values?: Record<string, string> }) {
    return this.catalogue.updateSignIn(id, body, caller);
  }

  @Get('connections/:id/sample')
  sample(@VisCallerParam() caller: VisCaller, @Param('id') id: string, @Query('list') list?: string) {
    return this.catalogue.sampleOf(id, list, caller);
  }

  @Post('connections/:id/integrations')
  startIntegration(
    @VisCallerParam() caller: VisCaller,
    @Param('id') id: string,
    @Body() body: { list?: string; targetConnectionId?: string },
  ) {
    return this.catalogue.startIntegration(id, body, caller);
  }
}
