import { LifecycleService } from '../lifecycle/lifecycle.service';
import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Req, UseGuards } from '@nestjs/common';
import { AuthPayload } from '../auth/auth.types';
import { WorkspaceAuthGuard } from '../auth/workspace-auth.guard';
import { ClientsService } from './clients.service';
import { ClientContactDto, ClientDocumentDto, ClientDocumentVisibilityDto, ClientDto, CreateClientCommentDto } from './dto';

@Controller('api/clients')
@UseGuards(WorkspaceAuthGuard)
export class ClientsController {
  constructor(private readonly clients: ClientsService, private readonly lifecycle: LifecycleService) {}

  @Get()
  list(@Req() req: { user: AuthPayload }) {
    return this.clients.list(req.user);
  }

  @Get(':id')
  get(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.clients.get(req.user, id);
  }

  @Post()
  create(@Req() req: { user: AuthPayload }, @Body() dto: ClientDto) {
    return this.clients.create(req.user, dto);
  }

  @Put(':id')
  update(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: ClientDto) {
    return this.clients.update(req.user, id, dto);
  }

  @Delete(':id')
  remove(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.lifecycle.change(req.user, id, { kind: 'client', operation: 'trash' });
  }

  @Post(':id/contacts')
  addContact(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: ClientContactDto) {
    return this.clients.addContact(req.user, id, dto);
  }

  @Put(':id/contacts/:contactId')
  updateContact(
    @Req() req: { user: AuthPayload },
    @Param('id') id: string,
    @Param('contactId') contactId: string,
    @Body() dto: ClientContactDto,
  ) {
    return this.clients.updateContact(req.user, id, contactId, dto);
  }

  @Patch(':id/contacts/:contactId')
  patchContact(
    @Req() req: { user: AuthPayload },
    @Param('id') id: string,
    @Param('contactId') contactId: string,
    @Body() dto: ClientContactDto,
  ) {
    return this.clients.updateContact(req.user, id, contactId, dto);
  }

  @Delete(':id/contacts/:contactId')
  removeContact(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Param('contactId') contactId: string) {
    return this.clients.removeContact(req.user, id, contactId);
  }

  @Post(':id/documents')
  addDocument(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: ClientDocumentDto) {
    return this.clients.addDocument(req.user, id, dto);
  }

  @Delete(':id/documents/:docId')
  removeDocument(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Param('docId') docId: string) {
    return this.clients.removeDocument(req.user, id, docId);
  }

  @Patch(':id/documents/:docId/visibility')
  shareDocument(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Param('docId') docId: string,
    @Body() dto: ClientDocumentVisibilityDto,
  ) {
    return this.clients.shareDocument(req.user, id, docId, dto.portalVisible);
  }

  @Post(':id/comments')
  addComment(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: CreateClientCommentDto) {
    return this.clients.addComment(req.user, id, dto);
  }
}
