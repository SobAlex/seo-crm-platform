import { NotificationsService } from '../notifications/notifications.service';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ChatMemberRole, ChatRoomType, Prisma, Role } from '@prisma/client';
import { accessRole } from '../access';
import { AuthPayload } from '../auth/auth.types';
import { currentActor, lockCompany } from '../auth/membership-policy';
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
    orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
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
  constructor(private readonly prisma: PrismaService, private readonly notifications: NotificationsService) {}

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
        isActive: true, blockedAt: null, user: { blockedAt: null },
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
                roomId: room.id, deletedAt: null,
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

    return this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      const live = await currentActor(tx, actor);
      this.assertStaff(live);
      const peer = await tx.companyMember.findFirst({ where: { companyId: live.companyId, userId: targetId,
        isActive: true, blockedAt: null, role: { not: Role.client }, user: { blockedAt: null },
      }, select: { userId: true } });
      if (!peer) throw new NotFoundException('Сотрудник не найден');
      const directKey = [live.sub, targetId].sort().join(':');
      const key = { companyId: live.companyId, directKey };
      const existing = await tx.chatRoom.findUnique({ where: { companyId_directKey: key }, include: ROOM_INCLUDE });
      const room = existing ?? await tx.chatRoom.create({ data: { ...key, type: ChatRoomType.DIRECT,
        createdById: live.sub, members: { create: [{ userId: live.sub }, { userId: targetId }] },
      }, include: ROOM_INCLUDE });
      return this.presentRoom(room, live.sub, 0);
    });
  }

  async createGroup(actor: AuthPayload, dto: CreateGroupRoomDto) {
    this.assertStaff(actor);
    const title = dto.title.trim();
    if (!title) throw new BadRequestException('Укажите название группы');
    return this.prisma.$transaction(async tx => {
      await lockCompany(tx, actor.companyId);
      const live = await currentActor(tx, actor);
      this.assertStaff(live);
      const validIds = await this.validStaffMemberIds(tx, live.companyId, dto.memberIds, live.sub);
      const created = await tx.chatRoom.create({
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
      return this.presentRoom(created, live.sub, 0);
    });
  }

  async updateGroup(actor: AuthPayload, roomId: string, dto: UpdateGroupRoomDto) {
    this.assertStaff(actor);
    const updated = await this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      const live = await currentActor(tx, actor);
      this.assertStaff(live);
      const room = await this.findRoomForMember(live.companyId, roomId, live.sub, tx);
      if (room.type !== ChatRoomType.GROUP) {
        throw new BadRequestException('Настройки доступны только для групповых чатов');
      }
      const me = room.members.find(member => member.userId === live.sub);
      const canManage = me?.role === ChatMemberRole.ADMIN || ['owner', 'seo_head', 'mgr_head'].includes(accessRole(live.role));
      if (!canManage) throw new ForbiddenException('Изменять группу может её администратор или руководитель');
      const nextTitle = dto.title !== undefined ? dto.title.trim() : room.title;
      if (!nextTitle) throw new BadRequestException('Укажите название группы');
      if (dto.memberIds !== undefined) {
        const desiredIds = await this.validStaffMemberIds(tx, live.companyId, dto.memberIds, live.sub);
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

  async getMessages(actor: AuthPayload, roomId: string, before?: string) {
    this.assertStaff(actor);
    const room = await this.findRoomForMember(actor.companyId, roomId, actor.sub);
    const cursor = before ? await this.prisma.chatMessage.findFirst({ where: { id: before, roomId },
      select: { id: true, createdAt: true },
    }) : null;
    if (before && !cursor) throw new NotFoundException('Сообщение не найдено');
    const rows = await this.prisma.chatMessage.findMany({
      where: { roomId: room.id, ...(cursor && { OR: [{ createdAt: { lt: cursor.createdAt } },
        { createdAt: cursor.createdAt, id: { lt: cursor.id } }] }) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 201,
      include: { sender: { select: { id: true, firstName: true, lastName: true } } },
    });
    const page = rows.slice(0, 200);
    if (!before && page[0]) await this.prisma.chatMember.updateMany({
      where: { roomId: room.id, userId: actor.sub, lastReadAt: { lt: page[0].createdAt } },
      data: { lastReadAt: page[0].createdAt },
    });
    return { room: this.presentRoom(room, actor.sub, 0), messages: page.reverse().map(row => this.presentMessage(row)),
      before: rows.length > 200 ? page[0].id : null };
  }

  async sendMessage(actor: AuthPayload, roomId: string, dto: CreateChatMessageDto) {
    this.assertStaff(actor);
    const urls = (dto.attachments ?? []).map(attachment => attachment.url);
    const text = (dto.text ?? '').trim() || (urls.length ? 'Вложение' : '');
    if (!text || text.length > 20000) throw new BadRequestException('Введите сообщение длиной до 20 000 символов');
    return this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      const live = await currentActor(tx, actor);
      this.assertStaff(live);
      const room = await this.findRoomForMember(live.companyId, roomId, live.sub, tx);
      const sender = { select: { id: true, firstName: true, lastName: true } } as const;
      if (dto.requestId) {
        const existing = await tx.chatMessage.findUnique({ where: { roomId_senderId_requestId: {
          roomId: room.id, senderId: live.sub, requestId: dto.requestId,
        } }, include: { sender } });
        if (existing) return this.presentMessage(existing);
      }
      const attachments = await bindAttachments(tx, live, 'CHAT', room.id, urls);
      const saved = await tx.chatMessage.create({ data: { roomId: room.id, senderId: live.sub, text,
        requestId: dto.requestId, attachments: attachments.map(file => ({ ...file })),
      }, include: { sender } });
      await tx.chatRoom.update({ where: { id: room.id }, data: { updatedAt: saved.createdAt } });
      await tx.chatMember.updateMany({ where: { roomId: room.id, userId: live.sub }, data: { lastReadAt: saved.createdAt } });
      await this.notifications.record(tx, room.members.map(member => ({ companyId: live.companyId, userId: member.userId,
        actorId: live.sub, type: 'CHAT_MESSAGE', eventKey: 'chat:' + saved.id, objectId: saved.id,
        title: 'Новое сообщение', message: 'У вас новое сообщение в рабочем чате.', link: '/chat?room=' + room.id,
      })));
      return this.presentMessage(saved);
    });
  }

  async removeMessage(actor: AuthPayload, roomId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      const live = await currentActor(tx, actor);
      this.assertStaff(live);
      await this.findRoomForMember(live.companyId, roomId, live.sub, tx);
      const row = await tx.chatMessage.findFirst({ where: { id, roomId }, select: { senderId: true, deletedAt: true } });
      if (!row) throw new NotFoundException('Сообщение не найдено');
      if (row.senderId !== live.sub) throw new ForbiddenException('Удалить сообщение может его автор');
      if (!row.deletedAt) await tx.chatMessage.update({ where: { id }, data: { deletedAt: new Date(), deletedById: live.sub } });
      return { id, deleted: true };
    });
  }

  private presentMessage(message: {
    id: string; roomId: string; senderId: string | null; sender: { firstName: string; lastName: string } | null;
    text: string; attachments: Prisma.JsonValue | null; createdAt: Date; deletedAt: Date | null;
  }) {
    return { id: message.id, roomId: message.roomId, senderId: message.senderId, author: personFullName(message.sender),
      text: message.deletedAt ? 'Сообщение удалено' : message.text,
      attachments: message.deletedAt ? [] : normalizeAttachments(message.attachments),
      createdAt: message.createdAt, deletedAt: message.deletedAt,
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
            roomId: m.roomId, deletedAt: null,
            createdAt: { gt: m.lastReadAt },
            OR: [{ senderId: null }, { senderId: { not: actor.sub } }],
          },
        }),
      ),
    );
    return { unreadCount: counts.reduce((acc, n) => acc + n, 0) };
  }

  private async validStaffMemberIds(db: Prisma.TransactionClient, companyId: string, requestedIds: string[], actorId: string): Promise<string[]> {
    const cleanIds = Array.from(new Set([actorId, ...requestedIds.map((id) => id.trim()).filter(Boolean)]));
    const staff = await db.companyMember.findMany({
      where: {
        companyId,
        userId: { in: cleanIds },
        isActive: true, blockedAt: null, user: { blockedAt: null },
        role: { not: Role.client },
      },
      select: { userId: true },
    });
    if (staff.length !== cleanIds.length) throw new NotFoundException('Участник группы недоступен');
    return staff.map((s) => s.userId);
  }

  private async findRoomForMember(companyId: string, roomId: string, userId: string, db: Prisma.TransactionClient = this.prisma): Promise<RoomRow> {
    const room = await db.chatRoom.findFirst({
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
            preview: last.deletedAt ? 'Сообщение удалено' : previewText(last.text, lastAttachments.length),
            createdAt: last.createdAt,
          }
        : null,
    };
  }
}
