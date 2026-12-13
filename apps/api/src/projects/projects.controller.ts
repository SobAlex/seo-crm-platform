import { LifecycleService } from '../lifecycle/lifecycle.service';
import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { AuthPayload } from '../auth/auth.types';
import { WorkspaceAuthGuard } from '../auth/workspace-auth.guard';
import {
  AddRoadmapItemDto,
  ApplyMonthlyPlanDto,
  AttachPlanTaskDto,
  CreateProjectDto,
  CreateWorkingRoadmapDto,
  LoadPlanTemplateDto,
  ProjectMemberDto,
  ProjectMetricFactDto,
  RoadmapWorkflowDto,
  ScheduleRoadmapItemDto,
  UpdateProjectDto,
  UpdateProjectMemberDto,
  UpsertMetricFactsDto,
  UpsertMetricPlansDto,
  WorkingRoadmapStageDto,
  WorkingRoadmapItemDto,
} from './dto';
import { ProjectsService } from './projects.service';

@Controller('api/projects')
@UseGuards(WorkspaceAuthGuard)
export class ProjectsController {
  constructor(private readonly projects: ProjectsService, private readonly lifecycle: LifecycleService) {}

  @Get()
  list(
    @Req() req: { user: AuthPayload },
    @Query('kpiMonth') kpiMonth?: string,
    @Query('scope') scope?: string,
  ) {
    return this.projects.list(req.user, kpiMonth, scope);
  }

  @Get('analytics/overview')
  analyticsOverview(
    @Req() req: { user: AuthPayload },
    @Query('kpiMonth') kpiMonth?: string,
    @Query('fromMonth') fromMonth?: string,
    @Query('toMonth') toMonth?: string,
    @Query('scope') scope?: string,
  ) {
    return this.projects.getAnalyticsOverview(req.user, {
      kpiMonth,
      fromMonth,
      toMonth,
      scope,
    });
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
    return this.lifecycle.change(req.user, id, { kind: 'project', operation: 'archive' });
  }

  @Delete(':id')
  remove(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.lifecycle.change(req.user, id, { kind: 'project', operation: 'trash' });
  }

  @Post(':id/members')
  addMember(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: ProjectMemberDto) {
    return this.projects.addMember(req.user, id, dto);
  }

  @Get(':id/members/history')
  history(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Query('before') before?: string) {
    return this.projects.teamHistory(req.user, id, before);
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

  @Get(':id/metrics')
  metricsList(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.projects.listMonthlyMetrics(req.user, id);
  }

  @Get(':id/kpi')
  kpiForMonth(
    @Req() req: { user: AuthPayload },
    @Param('id') id: string,
    @Query('month') month?: string,
  ) {
    return this.projects.getKpiForMonth(req.user, id, month);
  }

  @Put(':id/metrics/plans')
  upsertMetricPlans(
    @Req() req: { user: AuthPayload },
    @Param('id') id: string,
    @Body() dto: UpsertMetricPlansDto,
  ) {
    return this.projects.upsertMetricPlans(req.user, id, dto);
  }

  @Put(':id/metrics/facts')
  upsertMetricFacts(
    @Req() req: { user: AuthPayload },
    @Param('id') id: string,
    @Body() dto: UpsertMetricFactsDto,
  ) {
    return this.projects.upsertMetricFacts(req.user, id, dto);
  }

  @Put(':id/metrics/fact')
  upsertFact(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: ProjectMetricFactDto) {
    return this.projects.upsertFact(req.user, id, dto);
  }

  @Post(':id/monthly-plans/apply')
  applyPlan(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: ApplyMonthlyPlanDto) {
    return this.projects.applyMonthlyPlan(req.user, id, dto);
  }

  @Get(':id/tasks')
  tasksList(
    @Req() req: { user: AuthPayload },
    @Param('id') id: string,
    @Query('planMonth') planMonth?: string,
  ) {
    return this.projects.listTasks(req.user, id, planMonth);
  }

  @Post(':id/load-plan-template')
  loadPlanTemplate(
    @Req() req: { user: AuthPayload },
    @Param('id') id: string,
    @Body() dto: LoadPlanTemplateDto,
  ) {
    return this.projects.loadPlanTemplate(req.user, id, dto);
  }

  @Post(':id/monthly-plans/:month/tasks')
  attachTask(
    @Req() req: { user: AuthPayload }, @Param('id') id: string, @Param('month') month: string, @Body() dto: AttachPlanTaskDto,
  ) {
    return this.projects.attachPlanTask(req.user, id, month, dto);
  }

  @Get(':id/monthly-plans/:month/hours')
  planHours(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Param('month') month: string) {
    return this.projects.planHours(req.user, id, month);
  }

  @Get(':id/roadmap')
  roadmap(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.projects.roadmapState(req.user, id);
  }

  @Post(':id/roadmap')
  configureRoadmap(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: CreateWorkingRoadmapDto) {
    return this.projects.configureRoadmap(req.user, id, dto);
  }

  @Post(':id/roadmap/:roadmapId/archive')
  archiveRoadmap(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Param('roadmapId') roadmapId: string) {
    return this.projects.setRoadmapArchive(req.user, id, roadmapId, false);
  }

  @Post(':id/roadmap/:roadmapId/restore')
  restoreRoadmap(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Param('roadmapId') roadmapId: string) {
    return this.projects.setRoadmapArchive(req.user, id, roadmapId, true);
  }

  @Patch(':id/roadmap/:roadmapId/workflow')
  setRoadmapWorkflow(
    @Req() req: { user: AuthPayload }, @Param('id') id: string, @Param('roadmapId') roadmapId: string,
    @Body() dto: RoadmapWorkflowDto,
  ) {
    return this.projects.setRoadmapWorkflow(req.user, id, roadmapId, dto);
  }

  @Post(':id/roadmap-stages')
  addStage(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: WorkingRoadmapStageDto) {
    return this.projects.saveWorkingStage(req.user, id, dto);
  }

  @Patch(':id/roadmap-stages/:stageId')
  updateStage(
    @Req() req: { user: AuthPayload }, @Param('id') id: string, @Param('stageId') stageId: string,
    @Body() dto: WorkingRoadmapStageDto,
  ) {
    return this.projects.saveWorkingStage(req.user, id, dto, stageId);
  }

  @Post(':id/roadmap-items')
  addRoadmapItem(
    @Req() req: { user: AuthPayload },
    @Param('id') id: string,
    @Body() dto: AddRoadmapItemDto,
  ) {
    return this.projects.addRoadmapItem(req.user, id, dto);
  }

  @Post(':id/roadmap-items/:itemId/schedule')
  scheduleRoadmapItem(
    @Req() req: { user: AuthPayload },
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() dto: ScheduleRoadmapItemDto,
  ) {
    return this.projects.scheduleRoadmapItem(req.user, id, itemId, dto);
  }

  @Patch(':id/roadmap-items/:itemId')
  updateRoadmapItem(
    @Req() req: { user: AuthPayload }, @Param('id') id: string, @Param('itemId') itemId: string,
    @Body() dto: WorkingRoadmapItemDto,
  ) {
    return this.projects.updateRoadmapItem(req.user, id, itemId, dto);
  }
}
