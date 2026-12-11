import { BadRequestException, Controller, Get, NotFoundException, Param, Post, Req, Res, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { open, unlink, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { Response } from 'express';
import { scopeFor } from '../access';
import type { TenantContext } from '../auth/auth.types';
import { type TenantRequest, WorkspaceAuthGuard } from '../auth/workspace-auth.guard';
import { PrismaService } from '../prisma/prisma.service';
import { decodeUploadedFilename, resolveUploadsDir, safeUploadExtension } from './files.constants';

interface UploadedMulterFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const storedFile = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}(\.[a-z0-9]{1,12})?$/;
const imageTypes = new Map([
  ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.png', 'image/png'], ['.gif', 'image/gif'],
  ['.webp', 'image/webp'], ['.avif', 'image/avif'],
]);

@Controller('api/files')
@UseGuards(WorkspaceAuthGuard)
export class FilesController {
  constructor(private readonly prisma: PrismaService) {}

  @Post('upload')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES } }))
  async upload(@Req() req: TenantRequest, @UploadedFile() file?: UploadedMulterFile) {
    if (!file?.buffer) throw new BadRequestException('Выберите файл для загрузки');
    const originalName = decodeUploadedFilename(file.originalname);
    const name = randomUUID() + safeUploadExtension(originalName);
    const targetPath = join(resolveUploadsDir(), name);
    await writeFile(targetPath, file.buffer, { flag: 'wx', mode: 0o600 });
    try {
      await this.prisma.workspaceFile.create({ data: { name, companyId: req.user.companyId, uploaderId: req.user.sub } });
    } catch (error) {
      await unlink(targetPath);
      throw error;
    }
    return { id: name, url: '/uploads/' + name, originalName, mimeType: file.mimetype || 'application/octet-stream', size: file.size };
  }

  @Get(':name')
  async download(@Req() req: TenantRequest, @Param('name') name: string, @Res({ passthrough: true }) res: Response) {
    const actor = req.user;
    if (!storedFile.test(name)) throw new NotFoundException();
    const file = await this.prisma.workspaceFile.findUnique({ where: { name } });
    if (!file || file.companyId !== actor.companyId ||
      (file.uploaderId !== actor.sub && !await this.canReadReference(actor, '/uploads/' + name))) throw new NotFoundException();

    let handle;
    try { handle = await open(join(resolveUploadsDir(), name), 'r'); } catch { throw new NotFoundException(); }
    const type = imageTypes.get(extname(name));
    res.set('Content-Security-Policy', "default-src 'none'; sandbox");
    res.set('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(handle.createReadStream(), {
      type: type ?? 'application/octet-stream', disposition: type ? 'inline' : `attachment; filename="${name}"`,
    });
  }

  private async canReadReference(actor: TenantContext, url: string) {
    const match: Prisma.JsonFilter = { array_contains: [{ url }] };
    const inProject = { members: { some: { userId: actor.sub } } };
    const taskScope = scopeFor(actor, 'task.view');
    const clientScope = scopeFor(actor, 'client.view');
    const [task, clientDoc, clientComment, message] = await Promise.all([
      taskScope === 'workspace' || taskScope === 'member' ? this.prisma.taskComment.findFirst({
        where: {
          attachments: match,
          task: { companyId: actor.companyId, trashedAt: null, ...(taskScope === 'member' ? { project: inProject } : {}) },
        },
        select: { id: true },
      }) : null,
      clientScope === 'workspace' || clientScope === 'member' ? this.prisma.clientDocument.findFirst({
        where: { url, client: { companyId: actor.companyId, trashedAt: null,
          ...(clientScope === 'member' ? { projects: { some: inProject } } : {}) } },
        select: { id: true },
      }) : null,
      clientScope === 'workspace' || clientScope === 'member' ? this.prisma.clientComment.findFirst({
        where: { attachments: match, client: { companyId: actor.companyId, trashedAt: null,
          ...(clientScope === 'member' ? { projects: { some: inProject } } : {}) } },
        select: { id: true },
      }) : null,
      this.prisma.chatMessage.findFirst({
        where: { attachments: match, room: { companyId: actor.companyId, members: { some: { userId: actor.sub } } } },
        select: { id: true },
      }),
    ]);
    return Boolean(task || clientDoc || clientComment || message);
  }
}
