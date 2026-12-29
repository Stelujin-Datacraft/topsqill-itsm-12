import { Body, Controller, Delete, Get, Headers, Param, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../../common/decorators/public.decorator';
import { VisAccessGuard, VisCallerParam, type VisCaller } from '../security/vis-caller';
import { MidService } from './mid.service';
import type { Sealed } from './seal';

@Controller('vis')
export class MidController {
  constructor(private readonly mid: MidService) {}

  @UseGuards(VisAccessGuard)
  @Get('mid-servers')
  list(@VisCallerParam() caller: VisCaller) {
    return this.mid.list(caller);
  }

  @UseGuards(VisAccessGuard)
  @Post('mid-servers')
  create(@VisCallerParam() caller: VisCaller, @Body() body: { name?: string }) {
    return this.mid.create(body, caller);
  }

  @UseGuards(VisAccessGuard)
  @Post('mid-servers/:id/key')
  rotate(@VisCallerParam() caller: VisCaller, @Param('id') id: string) {
    return this.mid.rotate(id, caller);
  }

  @UseGuards(VisAccessGuard)
  @Delete('mid-servers/:id')
  remove(@VisCallerParam() caller: VisCaller, @Param('id') id: string) {
    return this.mid.remove(id, caller);
  }

  /** The MID server program asks for work. The key is the only sign-in. */
  @Public()
  @SkipThrottle()
  @Post('mid/poll')
  poll(@Headers('authorization') authorization: string | undefined, @Body() body: { replies?: Array<{ id: string; sealed: Sealed }> }) {
    return this.mid.poll(authorization, body || {});
  }

  @Public()
  @SkipThrottle()
  @Get('mid/program')
  program(@Res() res: Response) {
    const file = this.mid.program();
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${file.name}"`);
    res.send(file.body);
  }
}
