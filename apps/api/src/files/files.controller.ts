import { BadRequestException, Controller, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { decodeUploadedFilename, resolveUploadsDir, safeUploadExtension } from './files.constants';

interface UploadedMulterFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

@Controller('api/files')
@UseGuards(JwtAuthGuard)
export class FilesController {
  @Post('upload')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES } }))
  async upload(@UploadedFile() file?: UploadedMulterFile) {
    if (!file || !file.buffer) {
      throw new BadRequestException('Выберите файл для загрузки');
    }
    const originalName = decodeUploadedFilename(file.originalname);
    const ext = safeUploadExtension(originalName);
    const storedName = `${randomUUID()}${ext}`;
    const targetPath = join(resolveUploadsDir(), storedName);
    await writeFile(targetPath, file.buffer);

    return {
      id: storedName,
      url: `/uploads/${storedName}`,
      originalName,
      mimeType: file.mimetype || 'application/octet-stream',
      size: file.size,
    };
  }
}
