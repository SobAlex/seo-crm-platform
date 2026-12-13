import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { type TenantRequest, WorkspaceAuthGuard } from '../../auth/workspace-auth.guard';
import { BudgetService } from './budget.service';
import { BudgetConditionsDto, CorrectExpenseDto, CreateExpenseDto } from './dto';

@Controller('api/projects/:id/budget')
@UseGuards(WorkspaceAuthGuard)
export class BudgetController {
  constructor(private readonly budget: BudgetService) {}

  @Get()
  read(@Req() request: TenantRequest, @Param('id') id: string, @Query('month') month?: string, @Query('taskId') taskId?: string) {
    return this.budget.read(request.user, id, month, taskId);
  }

  @Put('conditions')
  conditions(@Req() request: TenantRequest, @Param('id') id: string, @Body() dto: BudgetConditionsDto) {
    return this.budget.setConditions(request.user, id, dto);
  }

  @Post('expenses')
  create(@Req() request: TenantRequest, @Param('id') id: string, @Body() dto: CreateExpenseDto) {
    return this.budget.create(request.user, id, dto);
  }

  @Patch('expenses/:expenseId')
  correct(
    @Req() request: TenantRequest,
    @Param('id') id: string,
    @Param('expenseId', new ParseUUIDPipe()) expenseId: string,
    @Body() dto: CorrectExpenseDto,
  ) {
    return this.budget.correct(request.user, id, expenseId, dto);
  }
}
