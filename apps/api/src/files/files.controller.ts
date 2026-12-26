import {
  BadRequestException, Controller, Get, NotFoundException, Param, Post, Req, Res,
  StreamableFile, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma, WorkspaceFile } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { open, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Response } from 'express';
import { assertCan, scopeFor } from '../access';
import { portalApprovalWhere } from '../approvals/approval-scope';
import type { TenantContext } from '../auth/auth.types';
import { AllowExternalRoles, type TenantRequest, WorkspaceAuthGuard } from '../auth/workspace-auth.guard';
import { projectWhere, taskViewWhere } from '../object-access';
import { PrismaService } from '../prisma/prisma.service';
import { STAGED_FILE_TTL_MS } from './attachments';
import {
  resolveUploadsDir, safeContentType, safeOriginalName, safeUploadExtension, STORED_FILE_NAME, UPLOAD_PREFIX,
} from './files.constants';

interface UploadedMulterFile {
  originalname: string;
  size: number;
  buffer: Buffer;
}

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

@Controller('api/files')
@UseGuards(WorkspaceAuthGuard)
export class FilesController {
  constructor(private readonly prisma: PrismaService) {}

  @Post('upload')
  @AllowExternalRoles('contractor')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 0 } }))
  async upload(@Req() req: TenantRequest, @UploadedFile() file?: UploadedMulterFile) {
    const actor = req.user;
    assertCan(actor, 'comment.internal.write');
    if (!file?.buffer.length) throw new BadRequestException('Выберите файл для загрузки');
    const originalName = safeOriginalName(file.originalname);
    const name = randomUUID() + safeUploadExtension(originalName);
    const contentType = safeContentType(file.buffer);
    const targetPath = join(resolveUploadsDir(), name);
    await writeFile(targetPath, file.buffer, { flag: 'wx', mode: 0o600 });
    try {
      await this.prisma.workspaceFile.create({
        data: { name, companyId: actor.companyId, uploaderId: actor.sub, originalName, contentType, size: file.size },
      });
    } catch (error) {
      await unlink(targetPath).catch(() => {});
      throw error;
    }
    return { id: name, url: UPLOAD_PREFIX + name, originalName, mimeType: contentType, size: file.size };
  }

  @Get(':name')
  @AllowExternalRoles('contractor', 'client')
  async download(@Req() req: TenantRequest, @Param('name') name: string, @Res({ passthrough: true }) res: Response) {
    const actor = req.user;
    if (!STORED_FILE_NAME.test(name)) throw new NotFoundException();
    const file = await this.prisma.workspaceFile.findFirst({ where: { name, companyId: actor.companyId } });
    if (!file || !await this.canRead(actor, file)) throw new NotFoundException();

    const handle = await open(join(resolveUploadsDir(), name), constants.O_RDONLY | constants.O_NOFOLLOW)
      .catch(() => { throw new NotFoundException(); });
    try {
      const stat = await handle.stat();
      if (!stat.isFile()) throw new NotFoundException();
      const header = Buffer.alloc(16);
      const { bytesRead } = await handle.read(header, 0, header.length, 0);
      const type = safeContentType(header.subarray(0, bytesRead));
      res.set('Content-Security-Policy', "default-src 'none'; sandbox");
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Cache-Control', 'private, no-store');
      return new StreamableFile(handle.createReadStream({ start: 0 }), {
        type,
        length: stat.size,
        disposition: type.startsWith('image/') ? 'inline' : `attachment; filename="${name}"`,
      });
    } catch (error) {
      await handle.close();
      throw error;
    }
  }

  private async canRead(actor: TenantContext, file: WorkspaceFile): Promise<boolean> {
    if (!file.scopeKind || !file.scopeId) {
      return file.contentType !== null && file.uploaderId === actor.sub &&
        Date.now() - file.createdAt.getTime() <= STAGED_FILE_TTL_MS;
    }

    const url = UPLOAD_PREFIX + file.name;
    if (actor.role === 'contractor' && file.scopeKind !== 'TASK') return false;
    const match: Prisma.JsonFilter = { array_contains: [{ url }] };
    const select = { id: true };
    if (actor.role === 'client' && file.scopeKind !== 'APPROVAL' && file.scopeKind !== 'CLIENT') return false;
    switch (file.scopeKind) {
      case 'APPROVAL':
        return Boolean(await this.prisma.clientApproval.findFirst({ where: {
          id: file.scopeId, materials: match,
          ...(actor.role === 'client'
            ? { ...portalApprovalWhere(actor), status: { not: 'REVOKED' } }
            : { companyId: actor.companyId, project: projectWhere(actor, 'project.view') }),
        }, select }));
      case 'TASK':
        return Boolean(await this.prisma.task.findFirst({ where: {
          ...taskViewWhere(actor), id: file.scopeId, AND: [{ OR: [
            { descriptionFiles: match },
            { comments: { some: { attachments: match, removedAt: null, ...(actor.role === 'contractor' ? { isInternal: false } : {}) } } },
          ] }],
        }, select }));
      case 'CLIENT': {
        if (actor.role === 'client') return Boolean(await this.prisma.clientDocument.findFirst({
          where: { clientId: file.scopeId, url, portalVisible: true, client: { companyId: actor.companyId,
            trashedAt: null, archivedAt: null, portalUserId: actor.sub,
            portalMembership: { is: { id: actor.memberId, role: 'client', isActive: true, blockedAt: null } },
          } }, select,
        }));
        const scope = scopeFor(actor, 'client.view');
        if (scope !== 'workspace') return false;
        const client = { companyId: actor.companyId, trashedAt: null };
        const [document, comment] = await Promise.all([
          this.prisma.clientDocument.findFirst({ where: { clientId: file.scopeId, url, client }, select }),
          this.prisma.clientComment.findFirst({ where: { clientId: file.scopeId, attachments: match, client }, select }),
        ]);
        return Boolean(document || comment);
      }
      case 'EXPENSE': {
        const canView = scopeFor(actor, 'finance.expense.view') !== 'deny';
        const canWrite = scopeFor(actor, 'finance.expense.write') !== 'deny';
        if (!canView && !canWrite) return false;
        const project = projectWhere(actor, canView ? 'finance.expense.view' : 'finance.expense.write');
        return Boolean(await this.prisma.projectExpense.findFirst({
          where: {
            id: file.scopeId,
            companyId: actor.companyId,
            attachment: { path: ['url'], equals: url },
            period: { project },
            ...(!canView && { authorId: actor.sub, task: taskViewWhere(actor) }),
          },
          select,
        }));
      }
      case 'CHAT':
        return Boolean(await this.prisma.chatMessage.findFirst({
          where: {
            roomId: file.scopeId,
            deletedAt: null,
            attachments: match,
            room: { companyId: actor.companyId, members: { some: { userId: actor.sub } } },
          },
          select,
        }));
    }
  }
}
