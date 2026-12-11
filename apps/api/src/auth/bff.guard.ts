import { CanActivate, ExecutionContext, Injectable, NotFoundException } from '@nestjs/common';
import type { Request } from 'express';
import { centralHost, internalBffSecret, secretMatches, slugFromHost } from './auth-config';

export type BffRequest = Request & {
  crm: { host: string; token: string; rateSource: string };
};

@Injectable()
export class BffGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<BffRequest>();
    if (req.path === '/api/health' && req.method === 'GET') return true;

    const key = req.get('x-crm-bff') ?? '';
    const host = req.get('x-crm-host') ?? '';
    if (!secretMatches(key, internalBffSecret()) || (host !== centralHost() && !slugFromHost(host))) {
      throw new NotFoundException();
    }
    req.crm = {
      host,
      token: req.get('x-crm-session') ?? '',
      rateSource: req.get('x-crm-rate-source') || 'local',
    };
    context.switchToHttp().getResponse().set({
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
    });
    return true;
  }
}
