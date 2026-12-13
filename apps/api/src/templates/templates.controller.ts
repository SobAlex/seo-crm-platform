import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Req, UseGuards } from '@nestjs/common';
import { AuthPayload } from '../auth/auth.types';
import { WorkspaceAuthGuard } from '../auth/workspace-auth.guard';
import {
  CreateWorkflowDto,
  MonthlyPlanDto,
  MonthlyPlanItemDto,
  RoadmapDto,
  SaveBriefDto,
  StageDto,
  TypeDto,
  UpdateStageDto,
  UpdateWorkDto,
  WorkDto,
  WorkflowDto,
} from './dto';
import { TemplatesService } from './templates.service';

@Controller('api/templates')
@UseGuards(WorkspaceAuthGuard)
export class TemplatesController {
  constructor(private readonly templates: TemplatesService) {}

  @Get('types')
  types(@Req() req: { user: AuthPayload }) {
    return this.templates.types(req.user);
  }

  @Post('types')
  createType(@Req() req: { user: AuthPayload }, @Body() dto: TypeDto) {
    return this.templates.createType(req.user, dto);
  }

  @Put('types/:id')
  updateType(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: TypeDto) {
    return this.templates.updateType(req.user, id, dto);
  }

  @Patch('types/:id')
  patchType(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: TypeDto) {
    return this.templates.updateType(req.user, id, dto);
  }

  @Delete('types/:id')
  deleteType(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.templates.deleteType(req.user, id);
  }

  @Post('types/:id/duplicate')
  duplicateType(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.templates.duplicateType(req.user, id);
  }

  @Get('roadmaps')
  roadmaps(@Req() req: { user: AuthPayload }) {
    return this.templates.roadmaps(req.user);
  }

  @Post('roadmaps')
  createRoadmap(@Req() req: { user: AuthPayload }, @Body() dto: RoadmapDto) {
    return this.templates.createRoadmap(req.user, dto);
  }

  @Post('roadmaps/:id/duplicate')
  duplicate(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.templates.duplicateRoadmap(req.user, id);
  }

  @Put('roadmaps/:id')
  updateRoadmap(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: RoadmapDto) {
    return this.templates.updateRoadmap(req.user, id, dto);
  }

  @Patch('roadmaps/:id')
  patchRoadmap(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: RoadmapDto) {
    return this.templates.updateRoadmap(req.user, id, dto);
  }

  @Delete('roadmaps/:id')
  deleteRoadmap(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.templates.deleteRoadmap(req.user, id);
  }

  @Post('roadmaps/:id/stages')
  addStage(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: StageDto) {
    return this.templates.addStage(req.user, id, dto);
  }

  @Patch(['stages/:id', 'roadmaps/directions/:id'])
  patchStage(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: UpdateStageDto) {
    return this.templates.updateStage(req.user, id, dto);
  }

  @Put(['stages/:id', 'roadmaps/directions/:id'])
  putStage(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: UpdateStageDto) {
    return this.templates.updateStage(req.user, id, dto);
  }

  @Delete(['stages/:id', 'roadmaps/directions/:id'])
  deleteStage(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.templates.deleteStage(req.user, id);
  }

  @Post('stages/:id/duplicate')
  duplicateStage(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.templates.duplicateStage(req.user, id);
  }

  @Post('stages/:id/works')
  addWork(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: WorkDto) {
    return this.templates.addWork(req.user, id, dto);
  }

  @Patch(['works/:id', 'roadmaps/works/:id'])
  patchWork(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: UpdateWorkDto) {
    return this.templates.updateWork(req.user, id, dto);
  }

  @Put(['works/:id', 'roadmaps/works/:id'])
  putWork(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: UpdateWorkDto) {
    return this.templates.updateWork(req.user, id, dto);
  }

  @Delete(['works/:id', 'roadmaps/works/:id'])
  deleteWork(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.templates.deleteWork(req.user, id);
  }

  @Post('works/:id/duplicate')
  duplicateWork(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.templates.duplicateWork(req.user, id);
  }

  @Get('plans')
  plans(@Req() req: { user: AuthPayload }) {
    return this.templates.plans(req.user);
  }

  @Post('plans')
  createPlan(@Req() req: { user: AuthPayload }, @Body() dto: MonthlyPlanDto) {
    return this.templates.createPlan(req.user, dto);
  }

  @Put('plans/:id')
  updatePlan(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: MonthlyPlanDto) {
    return this.templates.updatePlan(req.user, id, dto);
  }

  @Patch('plans/:id')
  patchPlan(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: MonthlyPlanDto) {
    return this.templates.updatePlan(req.user, id, dto);
  }

  @Post('plans/:id/duplicate')
  duplicatePlan(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.templates.duplicatePlan(req.user, id);
  }

  @Delete('plans/:id')
  deletePlan(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.templates.deletePlan(req.user, id);
  }

  @Post('plans/:id/items')
  addPlanItem(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: MonthlyPlanItemDto) {
    return this.templates.addPlanItem(req.user, id, dto);
  }

  @Delete('plan-items/:id')
  deletePlanItem(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.templates.deletePlanItem(req.user, id);
  }

  @Get('workflows')
  workflows(@Req() req: { user: AuthPayload }) {
    return this.templates.workflows(req.user);
  }

  @Post('workflows')
  createWorkflow(@Req() req: { user: AuthPayload }, @Body() dto: CreateWorkflowDto) {
    return this.templates.createWorkflow(req.user, dto);
  }

  @Put('workflows/:id')
  updateWorkflow(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: WorkflowDto) {
    return this.templates.updateWorkflow(req.user, id, dto);
  }

  @Patch('workflows/:id')
  patchWorkflow(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: WorkflowDto) {
    return this.templates.updateWorkflow(req.user, id, dto);
  }

  @Delete('workflows/:id')
  deleteWorkflow(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.templates.deleteWorkflow(req.user, id);
  }

  @Post('workflows/:id/duplicate')
  duplicateWorkflow(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.templates.duplicateWorkflow(req.user, id);
  }

  @Get('brief')
  brief(@Req() req: { user: AuthPayload }) {
    return this.templates.brief(req.user);
  }

  @Get('briefs')
  briefs(@Req() req: { user: AuthPayload }) {
    return this.templates.briefTemplates(req.user);
  }

  @Get('briefs/:id')
  readBrief(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.templates.brief(req.user, id);
  }

  @Post('briefs')
  createBrief(@Req() req: { user: AuthPayload }, @Body() dto: SaveBriefDto) {
    return this.templates.saveBrief(req.user, dto, undefined, true);
  }

  @Put('briefs/:id')
  updateBrief(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: SaveBriefDto) {
    return this.templates.saveBrief(req.user, dto, id);
  }

  @Post('briefs/:id/duplicate')
  duplicateBrief(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.templates.duplicateBrief(req.user, id);
  }

  @Delete('briefs/:id')
  archiveBrief(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.templates.archiveBrief(req.user, id);
  }

  @Put('brief')
  saveBrief(@Req() req: { user: AuthPayload }, @Body() dto: SaveBriefDto) {
    return this.templates.saveBrief(req.user, dto);
  }

  @Patch('brief')
  patchBrief(@Req() req: { user: AuthPayload }, @Body() dto: SaveBriefDto) {
    return this.templates.saveBrief(req.user, dto);
  }
}
