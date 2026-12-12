import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ChatMemberRole, ChatRoomType, Prisma, Role } from '@prisma/client';
import { accessRole } from '../access';
import { AuthPayload } from '../auth/auth.types';
import { personFullName } from '../common/helpers';
import { bindAttachments, normalizeAttachments } from '../files/attachments';
import { PrismaService } from '../prisma/prisma.service';
import { CreateChatMessageDto, CreateGroupRoomDto, UpdateGroupRoomDto } from './dto';

const ROOM_INCLUDE = {
  members: {
    include: {
      user: { select: { id: true, firstName: true, lastName: true, avatar: true } },
    },
  },
  messages: {
    orderBy: { createdAt: 'desc' as const },
    take: 1,
    include: {
      sender: { select: { id: true, firstName: true, lastName: true } },
    },
  },
} satisfies Prisma.ChatRoomInclude;

type RoomRow = Prisma.ChatRoomGetPayload<{ include: typeof ROOM_INCLUDE }>;

function previewText(raw: string, attachmentsCount: number): string {
  const plain = raw
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain) return plain;
  return attachmentsCount > 0 ? 'Вложение' : '';
}

@Injectable()
export class ChatService {
  constructor(private readonly prisma: PrismaService) {}

  private assertStaff(actor: AuthPayload): void {
    if (accessRole(actor.role) === 'client') {
      throw new ForbiddenException('Внутренний чат недоступен для клиента');
    }
  }

  async listPeers(actor: AuthPayload) {
    this.assertStaff(actor);
    const rows = await this.prisma.companyMember.findMany({
      where: {
        companyId: actor.companyId,
        isActive: true,
        role: { not: Role.client },
        userId: { not: actor.sub },
      },
      include: {
        user: { select: { id: true, firstName: true, lastName: true, avatar: true } },
      },
      orderBy: [{ user: { firstName: 'asc' } }, { user: { lastName: 'asc' } }],
    });
    return rows.map((row) => ({
      id: row.user.id,
      name: personFullName(row.user),
      role: row.role,
      avatar: row.user.avatar,
    }));
  }

  async listRooms(actor: AuthPayload) {
    this.assertStaff(actor);
    const rooms = await this.prisma.chatRoom.findMany({
      where: {
        companyId: actor.companyId,
        members: { some: { userId: actor.sub } },
      },
      include: ROOM_INCLUDE,
      orderBy: { updatedAt: 'desc' },
    });

    const presented = await Promise.all(
      rooms.map(async (room) => {
        const me = room.members.find((m) => m.userId === actor.sub);
        const unreadCount = me
          ? await this.prisma.chatMessage.count({
              where: {
                roomId: room.id,
                createdAt: { gt: me.lastReadAt },
                OR: [{ senderId: null }, { senderId: { not: actor.sub } }],
              },
            })
          : 0;
        return this.presentRoom(room, actor.sub, unreadCount);
      }),
    );

    return presented.sort((a, b) => {
      const aTime = new Date(a.lastMessage?.createdAt ?? a.updatedAt).getTime();
      const bTime = new Date(b.lastMessage?.createdAt ?? b.updatedAt).getTime();
      return bTime - aTime;
    });
  }

  async openOrCreateDirect(actor: AuthPayload, targetUserId: string) {
    this.assertStaff(actor);
    const targetId = targetUserId.trim();
    if (!targetId || targetId === actor.sub) {
      throw new BadRequestException('Выберите другого сотрудника для диалога');
    }

    const peer = await this.prisma.companyMember.findFirst({
      where: { companyId: actor.companyId, userId: targetId, isActive: true, role: { not: Role.client } },
      select: { userId: true },
    });
    if (!peer) {
      throw new NotFoundException('Сотрудник не найден');
    }

    const candidates = await this.prisma.chatRoom.findMany({
      where: {
        companyId: actor.companyId,
        type: ChatRoomType.DIRECT,
        AND: [
          { members: { some: { userId: actor.sub } } },
          { members: { some: { userId: targetId } } },
        ],
      },
      include: ROOM_INCLUDE,
    });
    const existing = candidates.find((r) => r.members.length === 2);
    if (existing) {
      return this.presentRoom(existing, actor.sub, 0);
    }

    const created = await this.prisma.chatRoom.create({
      data: {
        companyId: actor.companyId,
        type: ChatRoomType.DIRECT,
        createdById: actor.sub,
        members: {
          create: [
            { userId: actor.sub, role: ChatMemberRole.MEMBER },
            { userId: targetId, role: ChatMemberRole.MEMBER },
          ],
        },
      },
      include: ROOM_INCLUDE,
    });
    return this.presentRoom(created, actor.sub, 0);
  }

  async createGroup(actor: AuthPayload, dto: CreateGroupRoomDto) {
    this.assertStaff(actor);
    const title = dto.title.trim();
    if (!title) throw new BadRequestException('Укажите название группы');
    const validIds = await this.validStaffMemberIds(actor.companyId, dto.memberIds, actor.sub);

    const created = await this.prisma.chatRoom.create({
      data: {
        companyId: actor.companyId,
        type: ChatRoomType.GROUP,
        title,
        createdById: actor.sub,
        members: {
          create: validIds.map((userId) => ({
            userId,
            role: userId === actor.sub ? ChatMemberRole.ADMIN : ChatMemberRole.MEMBER,
          })),
        },
      },
      include: ROOM_INCLUDE,
    });
    return this.presentRoom(created, actor.sub, 0);
  }

  async updateGroup(actor: AuthPayload, roomId: string, dto: UpdateGroupRoomDto) {
    this.assertStaff(actor);
    const room = await this.findRoomForMember(actor.companyId, roomId, actor.sub);
    if (room.type !== ChatRoomType.GROUP) {
      throw new BadRequestException('Настройки доступны только для групповых чатов');
    }

    const me = room.members.find((m) => m.userId === actor.sub);
    const role = accessRole(actor.role);
    const canManage = me?.role === ChatMemberRole.ADMIN || role === 'owner' || role === 'seo_head' || role === 'mgr_head';
    if (!canManage) {
      throw new ForbiddenException('Изменять группу может её администратор или руководитель');
    }

    const nextTitle = dto.title !== undefined ? dto.title.trim() : room.title;
    if (!nextTitle) throw new BadRequestException('Укажите название группы');

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.memberIds !== undefined) {
        const desiredIds = await this.validStaffMemberIds(actor.companyId, dto.memberIds, actor.sub);
        const currentIds = new Set(room.members.map((m) => m.userId));
        const desiredSet = new Set(desiredIds);
        const toRemove = room.members.filter((m) => !desiredSet.has(m.userId)).map((m) => m.userId);
        const toAdd = desiredIds.filter((uid) => !currentIds.has(uid));

        if (toRemove.length) {
          await tx.chatMember.deleteMany({
            where: { roomId: room.id, userId: { in: toRemove } },
          });
        }
        if (toAdd.length) {
          await tx.chatMember.createMany({
            data: toAdd.map((userId) => ({
              roomId: room.id,
              userId,
              role: ChatMemberRole.MEMBER,
            })),
          });
        }
      }

      return tx.chatRoom.update({
        where: { id: room.id },
        data: { title: nextTitle },
        include: ROOM_INCLUDE,
      });
    });

    return this.presentRoom(updated, actor.sub, 0);
  }

  async getMessages(actor: AuthPayload, roomId: string) {
    this.assertStaff(actor);
    const room = await this.findRoomForMember(actor.companyId, roomId, actor.sub);

    await this.prisma.chatMember.updateMany({
      where: { roomId: room.id, userId: actor.sub },
      data: { lastReadAt: new Date() },
    });

    const rows = await this.prisma.chatMessage.findMany({
      where: { roomId: room.id },
      orderBy: { createdAt: 'asc' },
      take: 200,
      include: {
        sender: { select: { id: true, firstName: true, lastName: true } },
      },
    });

    return {
      room: this.presentRoom(room, actor.sub, 0),
      messages: rows.map((msg) => ({
        id: msg.id,
        roomId: msg.roomId,
        senderId: msg.senderId,
        author: personFullName(msg.sender),
        text: msg.text,
        attachments: normalizeAttachments(msg.attachments),
        createdAt: msg.createdAt,
      })),
    };
  }

  async sendMessage(actor: AuthPayload, roomId: string, dto: CreateChatMessageDto) {
    this.assertStaff(actor);
    const room = await this.findRoomForMember(actor.companyId, roomId, actor.sub);
    const urls = (dto.attachments ?? []).map((attachment) => attachment.url);
    const text = (dto.text ?? '').trim() || (urls.length ? 'Вложение' : '');
    if (!text) throw new BadRequestException('Напишите сообщение или прикрепите файл');

    const now = new Date();
    const saved = await this.prisma.$transaction(async (tx) => {
      const attachments = await bindAttachments(tx, actor, 'CHAT', room.id, urls);
      const msg = await tx.chatMessage.create({
        data: {
          roomId: room.id,
          senderId: actor.sub,
          text,
          attachments: attachments.map((file) => ({ ...file })),
        },
        include: {
          sender: { select: { id: true, firstName: true, lastName: true } },
        },
      });
      await tx.chatRoom.update({
        where: { id: room.id },
        data: { updatedAt: now },
      });
      await tx.chatMember.updateMany({
        where: { roomId: room.id, userId: actor.sub },
        data: { lastReadAt: now },
      });
      return msg;
    });

    return {
      id: saved.id,
      roomId: saved.roomId,
      senderId: saved.senderId,
      author: personFullName(saved.sender),
      text: saved.text,
      attachments: normalizeAttachments(saved.attachments),
      createdAt: saved.createdAt,
    };
  }

  async getUnreadCount(actor: AuthPayload) {
    this.assertStaff(actor);
    const memberships = await this.prisma.chatMember.findMany({
      where: {
        userId: actor.sub,
        room: { companyId: actor.companyId },
      },
      select: { roomId: true, lastReadAt: true },
    });
    if (!memberships.length) return { unreadCount: 0 };

    const counts = await Promise.all(
      memberships.map((m) =>
        this.prisma.chatMessage.count({
          where: {
            roomId: m.roomId,
            createdAt: { gt: m.lastReadAt },
            OR: [{ senderId: null }, { senderId: { not: actor.sub } }],
          },
        }),
      ),
    );
    return { unreadCount: counts.reduce((acc, n) => acc + n, 0) };
  }

  private async validStaffMemberIds(companyId: string, requestedIds: string[], actorId: string): Promise<string[]> {
    const cleanIds = Array.from(new Set([actorId, ...requestedIds.map((id) => id.trim()).filter(Boolean)]));
    const staff = await this.prisma.companyMember.findMany({
      where: {
        companyId,
        userId: { in: cleanIds },
        isActive: true,
        role: { not: Role.client },
      },
      select: { userId: true },
    });
    return staff.map((s) => s.userId);
  }

  private async findRoomForMember(companyId: string, roomId: string, userId: string): Promise<RoomRow> {
    const room = await this.prisma.chatRoom.findFirst({
      where: { id: roomId, companyId },
      include: ROOM_INCLUDE,
    });
    if (!room) throw new NotFoundException('Чат не найден');
    if (!room.members.some((m) => m.userId === userId)) {
      throw new ForbiddenException('Нет доступа к этому чату');
    }
    return room;
  }

  private presentRoom(room: RoomRow, currentUserId: string, unreadCount: number) {
    const other = room.members.find((m) => m.userId !== currentUserId);
    const last = room.messages[0] ?? null;
    const lastAttachments = last ? normalizeAttachments(last.attachments) : [];
    const title = room.type === ChatRoomType.DIRECT ? personFullName(other?.user) : room.title || 'Групповой чат';

    return {
      id: room.id,
      type: room.type,
      title,
      unreadCount,
      updatedAt: room.updatedAt,
      members: room.members.map((m) => ({
        userId: m.userId,
        name: personFullName(m.user),
        role: m.role,
        avatar: m.user.avatar,
      })),
      lastMessage: last
        ? {
            id: last.id,
            senderId: last.senderId,
            author: personFullName(last.sender),
            preview: previewText(last.text, lastAttachments.length),
            createdAt: last.createdAt,
          }
        : null,
    };
  }
}
