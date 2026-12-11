import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { AuthPayload } from '../auth/auth.types';
import { WorkspaceAuthGuard } from '../auth/workspace-auth.guard';
import { GenerateReportDto, SendReportDto, UpdateReportDto, UpdateReportStatusDto } from './dto';
import { ReportsService } from './reports.service';

@Controller('api/reports')
@UseGuards(WorkspaceAuthGuard)
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  list(
    @Req() req: { user: AuthPayload },
    @Query('month') month?: string,
    @Query('status') status?: string,
  ) {
    return this.reports.getCompanyReports(req.user.companyId, { month, status });
  }

  @Get(':id')
  get(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.reports.getReport(req.user, id);
  }

  @Post('generate')
  generate(@Req() req: { user: AuthPayload }, @Body() dto: GenerateReportDto) {
    return this.reports.generateReport(req.user, dto.projectId, dto.month, dto.summaryText);
  }

  @Put(':id')
  update(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: UpdateReportDto) {
    return this.reports.updateReport(req.user, id, dto);
  }

  @Patch(':id')
  patch(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: UpdateReportDto) {
    return this.reports.updateReport(req.user, id, dto);
  }

  @Put(':id/status')
  status(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: UpdateReportStatusDto) {
    return this.reports.updateStatus(req.user, id, dto.status);
  }

  @Post(':id/send')
  send(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: SendReportDto) {
    return this.reports.sendReport(req.user, id, dto.email);
  }

  @Delete(':id')
  remove(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.reports.deleteReport(req.user, id);
  }
}
