import { LifecycleService } from '../lifecycle/lifecycle.service';
import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { AuthPayload } from '../auth/auth.types';
import { AllowExternalRoles, WorkspaceAuthGuard } from '../auth/workspace-auth.guard';
import { ChangeStatusDto, CorrectTaskTimeDto, CreateCommentDto, CreateTaskDto, DuplicateTaskDto, ReworkTaskDto, TaskCommentReportDto, TaskTimeDto, TransitionTaskDto, UpdateTaskCommentDto, UpdateTaskDto, UpdateTaskParticipantsDto } from './dto';
import { TasksService } from './tasks.service';

@Controller('api/tasks')
@UseGuards(WorkspaceAuthGuard)
export class TasksController {
  constructor(private readonly tasks: TasksService, private readonly lifecycle: LifecycleService) {}

  @Get()
  list(
    @Req() req: { user: AuthPayload },
    @Query('projectId') projectId?: string,
    @Query('planMonth') planMonth?: string,
  ) {
    return this.tasks.list(req.user, { projectId, planMonth });
  }

  @Post()
  create(@Req() req: { user: AuthPayload }, @Body() dto: CreateTaskDto) {
    return this.tasks.create(req.user, dto);
  }

  @Post(':id/duplicate')
  duplicate(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: DuplicateTaskDto) {
    return this.tasks.duplicate(req.user, id, dto.requestId);
  }

  @Get('assigned')
  @AllowExternalRoles('contractor')
  assigned(@Req() req: { user: AuthPayload }) {
    return this.tasks.assigned(req.user);
  }

  @Get('assigned/:id')
  @AllowExternalRoles('contractor')
  assignedDetail(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.tasks.assignedDetail(req.user, id);
  }

  @Get(':id')
  get(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.tasks.get(req.user, id);
  }

  @Put(':id')
  update(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: UpdateTaskDto) {
    return this.tasks.update(req.user, id, dto);
  }

  @Patch(':id')
  patchUpdate(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: UpdateTaskDto) {
    return this.tasks.update(req.user, id, dto);
  }

  @Patch(':id/participants')
  participants(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: UpdateTaskParticipantsDto) {
    return this.tasks.setParticipants(req.user, id, dto);
  }

  @Get(':id/time')
  @AllowExternalRoles('contractor')
  time(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.tasks.listTime(req.user, id);
  }

  @Post(':id/time')
  @AllowExternalRoles('contractor')
  logTime(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: TaskTimeDto) {
    return this.tasks.logTime(req.user, id, dto);
  }

  @Patch(':id/time/:entryId')
  correctTime(
    @Req() req: { user: AuthPayload }, @Param('id') id: string,
    @Param('entryId') entryId: string, @Body() dto: CorrectTaskTimeDto,
  ) {
    return this.tasks.correctTime(req.user, id, entryId, dto);
  }

  @Put(':id/status')
  status(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: ChangeStatusDto) {
    return this.tasks.changeStatus(req.user, id, dto);
  }

  @Patch(':id/status')
  @AllowExternalRoles('contractor')
  patchStatus(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: ChangeStatusDto) {
    return this.tasks.changeStatus(req.user, id, dto);
  }

  @Post(':id/comments')
  @AllowExternalRoles('contractor')
  comment(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: CreateCommentDto) {
    return this.tasks.comment(req.user, id, dto);
  }

  @Patch(':id/comments/:commentId/report')
  commentReport(
    @Req() req: { user: AuthPayload }, @Param('id') id: string, @Param('commentId') commentId: string,
    @Body() dto: TaskCommentReportDto,
  ) {
    return this.tasks.setCommentReport(req.user, id, commentId, dto.isInReport, dto.clientVisible);
  }

  @Post(':id/rework')
  rework(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: ReworkTaskDto) {
    return this.tasks.rework(req.user, id, dto);
  }

  @Patch(':id/comments/:commentId')
  editComment(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Param('commentId') commentId: string,
    @Body() dto: UpdateTaskCommentDto,
  ) {
    return this.tasks.editComment(req.user, id, commentId, dto);
  }

  @Delete(':id/comments/:commentId')
  removeComment(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Param('commentId') commentId: string) {
    return this.tasks.editComment(req.user, id, commentId);
  }

  @Post(':id/transition')
  @AllowExternalRoles('contractor')
  transition(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: TransitionTaskDto) {
    return this.tasks.transition(req.user, id, dto.action, dto.comment, dto.assigneeId);
  }

  @Delete(':id')
  remove(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.lifecycle.change(req.user, id, { kind: 'task', operation: 'trash' });
  }
}
