import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AuthPayload } from '../auth/auth.types';
import { WorkspaceAuthGuard } from '../auth/workspace-auth.guard';
import { ChatService } from './chat.service';
import { CreateChatMessageDto, CreateGroupRoomDto, DirectRoomDto, UpdateGroupRoomDto } from './dto';

@Controller('api/chat')
@UseGuards(WorkspaceAuthGuard)
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get('peers')
  peers(@Req() req: { user: AuthPayload }) {
    return this.chat.listPeers(req.user);
  }

  @Get('unread-count')
  unreadCount(@Req() req: { user: AuthPayload }) {
    return this.chat.getUnreadCount(req.user);
  }

  @Get('rooms')
  listRooms(@Req() req: { user: AuthPayload }) {
    return this.chat.listRooms(req.user);
  }

  @Post('rooms/direct')
  direct(@Req() req: { user: AuthPayload }, @Body() dto: DirectRoomDto) {
    return this.chat.openOrCreateDirect(req.user, dto.targetUserId);
  }

  @Post('rooms/group')
  createGroup(@Req() req: { user: AuthPayload }, @Body() dto: CreateGroupRoomDto) {
    return this.chat.createGroup(req.user, dto);
  }

  @Patch('rooms/:id')
  updateGroup(
    @Req() req: { user: AuthPayload },
    @Param('id') id: string,
    @Body() dto: UpdateGroupRoomDto,
  ) {
    return this.chat.updateGroup(req.user, id, dto);
  }

  @Get('rooms/:id/messages')
  getMessages(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Query('before') before?: string) {
    return this.chat.getMessages(req.user, id, before);
  }

  @Post('rooms/:id/messages')
  sendMessage(
    @Req() req: { user: AuthPayload },
    @Param('id') id: string,
    @Body() dto: CreateChatMessageDto,
  ) {
    return this.chat.sendMessage(req.user, id, dto);
  }

  @Delete('rooms/:id/messages/:messageId')
  removeMessage(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Param('messageId') messageId: string) {
    return this.chat.removeMessage(req.user, id, messageId);
  }
}
