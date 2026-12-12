import { Controller, Get, NotFoundException, Req, UseGuards } from '@nestjs/common';
import { assertCan, assertCanWithContext } from '../access';
import { AllowExternalRoles, type TenantRequest, WorkspaceAuthGuard } from '../auth/workspace-auth.guard';
import { personFullName } from '../common/helpers';
import { PrismaService } from '../prisma/prisma.service';
import { responsibleMember } from '../projects/team';

@Controller('api/portal')
@UseGuards(WorkspaceAuthGuard)
@AllowExternalRoles('client')
export class PortalController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async get(@Req() req: TenantRequest) {
    const actor = req.user;
    assertCan(actor, 'portal.view');
    const client = await this.prisma.client.findFirst({
      where: {
        companyId: actor.companyId,
        portalUserId: actor.sub,
        trashedAt: null,
        archivedAt: null,
        portalMembership: { is: { id: actor.memberId, role: 'client', isActive: true, blockedAt: null } },
      },
      select: {
        name: true,
        projects: {
          where: { companyId: actor.companyId, archivedAt: null, trashedAt: null, status: { not: 'ARCHIVED' } },
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          select: {
            id: true,
            name: true,
            domain: true,
            status: true,
            startDate: true,
            members: {
              where: {
                companyId: actor.companyId,
                projectRole: 'PM',
                membership: { isActive: true, blockedAt: null },
                user: { blockedAt: null },
              },
              orderBy: [{ isPrimary: 'desc' }, { id: 'asc' }],
              select: { projectRole: true, isPrimary: true, user: { select: { firstName: true, lastName: true } } },
              take: 2,
            },
          },
        },
        briefs: {
          where: { status: { in: ['SENT', 'COMPLETED'] }, archivedAt: null },
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          select: { id: true, status: true, publicToken: true, createdAt: true },
        },
      },
    });
    if (!client) throw new NotFoundException('Клиентская карточка недоступна');
    assertCanWithContext(actor, 'portal.view', { isPortalClient: true });
    return {
      clientName: client.name,
      projects: client.projects.map(({ members, ...project }) => {
        const manager = responsibleMember(members, 'PM');
        return { ...project, managerName: manager ? personFullName(manager.user) : null };
      }),
      briefs: client.briefs,
    };
  }
}
