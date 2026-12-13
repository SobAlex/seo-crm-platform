import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Post, Req, StreamableFile, UseGuards } from '@nestjs/common';
import { AllowExternalRoles, type TenantRequest, WorkspaceAuthGuard } from '../auth/workspace-auth.guard';
import { ReportPublicationsService } from './report-publications.service';
import { ReportsService } from './reports.service';
import { RespondReportDto } from './dto';

@Controller('api/public/reports')
export class PublicReportsController {
  constructor(private readonly reports: ReportsService, private readonly publications: ReportPublicationsService) {}

  @Get(':token')
  @Header('Cache-Control', 'private, no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @Header('X-Robots-Tag', 'noindex, nofollow, noarchive')
  async show(@Param('token') token: string) {
    return await this.publications.readPublic(token) ?? this.reports.getPublicReport(token);
  }

  @Get(':token/pdf')
  @Header('Cache-Control', 'private, no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @Header('X-Robots-Tag', 'noindex, nofollow, noarchive')
  async pdf(@Param('token') token: string) {
    const pdf = await this.publications.publicPdf(token);
    return new StreamableFile(pdf, { type: 'application/pdf', disposition: 'attachment; filename="seo-report.pdf"' });
  }
}

@Controller('api/portal/publications')
@UseGuards(WorkspaceAuthGuard)
@AllowExternalRoles('client')
export class PortalReportsController {
  constructor(private readonly publications: ReportPublicationsService) {}

  @Get()
  list(@Req() req: TenantRequest) {
    return this.publications.portalList(req.user);
  }

  @Post(':publicationId/respond')
  respond(@Req() req: TenantRequest, @Param('publicationId', new ParseUUIDPipe()) publicationId: string, @Body() dto: RespondReportDto) {
    return this.publications.respond(req.user, publicationId, dto);
  }

  @Get(':publicationId/pdf')
  @Header('Cache-Control', 'private, no-store')
  async pdf(@Req() req: TenantRequest, @Param('publicationId', new ParseUUIDPipe()) publicationId: string) {
    const pdf = await this.publications.portalPdf(req.user, publicationId);
    return new StreamableFile(pdf, { type: 'application/pdf', disposition: 'attachment; filename="seo-report.pdf"' });
  }
}
