import { LifecycleService } from '../lifecycle/lifecycle.service';
import { Body, Controller, Delete, Get, Header, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, StreamableFile, UseGuards } from '@nestjs/common';
import { AuthPayload } from '../auth/auth.types';
import { WorkspaceAuthGuard } from '../auth/workspace-auth.guard';
import { GenerateReportDto, SendReportDto, UpdateReportDto, UpdateReportStatusDto } from './dto';
import { ReportsService } from './reports.service';
import { ReportPublicationsService } from './report-publications.service';

@Controller('api/reports')
@UseGuards(WorkspaceAuthGuard)
export class ReportsController {
  constructor(private readonly reports: ReportsService, private readonly publications: ReportPublicationsService, private readonly lifecycle: LifecycleService) {}

  @Get()
  list(
    @Req() req: { user: AuthPayload },
    @Query('month') month?: string,
    @Query('status') status?: string,
  ) {
    return this.reports.getCompanyReports(req.user, { month, status });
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
    return this.publications.queue(req.user, id, dto);
  }

  @Get(':id/publications')
  versions(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.publications.list(req.user, id);
  }

  @Post(':id/publications')
  publish(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.publications.publish(req.user, id);
  }

  @Get(':id/publications/:publicationId/pdf')
  @Header('Cache-Control', 'private, no-store')
  async pdf(@Req() req: { user: AuthPayload }, @Param('id') id: string,
    @Param('publicationId', new ParseUUIDPipe()) publicationId: string,
  ) {
    const pdf = await this.publications.internalPdf(req.user, id, publicationId);
    return new StreamableFile(pdf, { type: 'application/pdf', disposition: 'attachment; filename="seo-report.pdf"' });
  }

  @Post(':id/publications/:publicationId/links')
  @Header('Cache-Control', 'private, no-store')
  createLink(@Req() req: { user: AuthPayload }, @Param('id') id: string,
    @Param('publicationId', new ParseUUIDPipe()) publicationId: string,
  ) {
    return this.publications.createLink(req.user, id, publicationId);
  }

  @Delete(':id/publications/:publicationId/links/:linkId')
  revokeLink(@Req() req: { user: AuthPayload }, @Param('id') id: string,
    @Param('publicationId', new ParseUUIDPipe()) publicationId: string, @Param('linkId', new ParseUUIDPipe()) linkId: string,
  ) {
    return this.publications.revokeLink(req.user, id, publicationId, linkId);
  }

  @Delete(':id')
  remove(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.lifecycle.change(req.user, id, { kind: 'report', operation: 'trash' });
  }
}
