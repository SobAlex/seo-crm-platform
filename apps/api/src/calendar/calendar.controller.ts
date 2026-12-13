import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { type TenantRequest, WorkspaceAuthGuard } from '../auth/workspace-auth.guard';
import { CalendarService } from './calendar.service';
import { CalendarEventDto } from './dto';

@Controller('api/calendar')
@UseGuards(WorkspaceAuthGuard)
export class CalendarController {
  constructor(private readonly calendar: CalendarService) {}

  @Get()
  list(@Req() req: TenantRequest, @Query('from') from?: string, @Query('to') to?: string,
    @Query('projectId') projectId?: string, @Query('userId') userId?: string, @Query('kind') kind?: string) {
    return this.calendar.list(req.user, { from, to, projectId, userId, kind });
  }

  @Post('events')
  create(@Req() req: TenantRequest, @Body() dto: CalendarEventDto) {
    return this.calendar.save(req.user, dto);
  }

  @Put('events/:id')
  save(@Req() req: TenantRequest, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: CalendarEventDto) {
    return this.calendar.save(req.user, dto, id);
  }

  @Delete('events/:id')
  cancel(@Req() req: TenantRequest, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.calendar.cancel(req.user, id);
  }
}
