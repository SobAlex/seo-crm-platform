import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Req, UseGuards } from '@nestjs/common';
import { AuthPayload } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  ApplyMonthlyPlanDto,
  CreateProjectDto,
  ProjectMemberDto,
  ProjectMetricFactDto,
  UpdateProjectDto,
  UpdateProjectMemberDto,
} from './dto';
import { ProjectsService } from './projects.service';

@Controller('api/projects')
@UseGuards(JwtAuthGuard)
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Get()
  list(@Req() req: { user: AuthPayload }) {
    return this.projects.list(req.user);
  }

  @Get(':id')
  get(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.projects.get(req.user, id);
  }

  @Post()
  create(@Req() req: { user: AuthPayload }, @Body() dto: CreateProjectDto) {
    return this.projects.create(req.user, dto);
  }

  @Put(':id')
  update(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: UpdateProjectDto) {
    return this.projects.update(req.user, id, dto);
  }

  @Patch(':id')
  patch(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: UpdateProjectDto) {
    return this.projects.update(req.user, id, dto);
  }

  @Post(':id/archive')
  archive(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.projects.archive(req.user, id);
  }

  @Delete(':id')
  remove(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.projects.remove(req.user, id);
  }

  @Post(':id/members')
  addMember(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: ProjectMemberDto) {
    return this.projects.addMember(req.user, id, dto);
  }

  @Patch(':id/members/:userId')
  patchMemberRole(
    @Req() req: { user: AuthPayload },
    @Param('id') id: string,
    @Param('userId') userId: string,
    @Body() dto: UpdateProjectMemberDto,
  ) {
    return this.projects.updateMemberRole(req.user, id, userId, dto);
  }

  @Put(':id/members/:userId')
  putMemberRole(
    @Req() req: { user: AuthPayload },
    @Param('id') id: string,
    @Param('userId') userId: string,
    @Body() dto: UpdateProjectMemberDto,
  ) {
    return this.projects.updateMemberRole(req.user, id, userId, dto);
  }

  @Delete(':id/members/:userId')
  removeMember(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Param('userId') userId: string) {
    return this.projects.removeMember(req.user, id, userId);
  }

  @Put(':id/metrics/fact')
  upsertFact(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: ProjectMetricFactDto) {
    return this.projects.upsertFact(req.user, id, dto);
  }

  @Post(':id/monthly-plans/apply')
  applyPlan(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: ApplyMonthlyPlanDto) {
    return this.projects.applyMonthlyPlan(req.user, id, dto);
  }
}
