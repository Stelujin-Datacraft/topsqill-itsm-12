import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../../common/decorators/public.decorator';
import { EntitlementsService } from '../../entitlements/entitlements.service';
import type { ConnectorAuthConfig } from '../core/connectors/index';
import { openSecret } from './secret-provider';
import { getVisStore, type VisRecord, type VisStore } from '../store/vis.store';

/** The signed-in person using Integration Studio. Background runs have no caller. */
export interface VisCaller {
  organizationId: string;
  /** Their own `Bearer <session token>`, passed on only to this app's Form API. */
  authorization: string;
  /** Hosts this app answers on, used to recognise its own Form API. */
  appHosts: string[];
}

export const VisCallerParam = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): VisCaller => ctx.switchToHttp().getRequest().visCaller,
);

/** Records saved before Studio kept an owner have no organization and stay visible to every signed-in user. */
export function ownedBy(row: VisRecord | null | undefined, organizationId: string): boolean {
  return !row?.organizationId || row.organizationId === organizationId;
}

/**
 * Whether a caller may see any Studio record. Executions, logs and events take their
 * owner from their integration; once that is deleted, only records with their own owner stay visible.
 */
export function visibleTo(store: VisStore, row: VisRecord, organizationId: string): boolean {
  if (row.organizationId || !row.integrationId) return ownedBy(row, organizationId);
  const integration = store.get('integrations', String(row.integrationId));
  return Boolean(integration) && ownedBy(integration, organizationId);
}

function hostOf(url: unknown): string | null {
  try {
    return new URL(String(url)).host.toLowerCase();
  } catch {
    return null;
  }
}

/** True only for this app's own Form API, so a session token is never sent to another server. */
export function isOwnFormApi(baseUrl: string, appHosts: string[]): boolean {
  const host = hostOf(baseUrl);
  if (!host || !appHosts.includes(host)) return false;
  return /^\/api\/form-api\/?$/i.test(new URL(baseUrl).pathname);
}

/**
 * The key saved on a connection. It is only used for the organization that saved
 * it, and only against the address it was saved for.
 */
export function savedKeyAuth(
  store: VisStore,
  conn: VisRecord,
  baseUrl: string,
  organizationId: string | null | undefined,
): ConnectorAuthConfig | undefined {
  if (!conn.credentialRefId || conn.authType === 'NONE' || baseUrl !== String(conn.baseUrl || '')) return undefined;
  if (!organizationId || conn.organizationId !== organizationId) return undefined;
  const saved = store.get('credentials', String(conn.credentialRefId))?._secretPayload;
  if (typeof saved !== 'string' || !saved) return undefined;
  const secret = openSecret(saved);
  if (conn.authType === 'BASIC') {
    const [username, ...password] = secret.split(':');
    return { type: 'BASIC_AUTH', extra: { username, password: password.join(':') } };
  }
  return { type: 'BEARER_TOKEN', extra: { token: secret } };
}

/** How Studio signs in to a Form API connection: its saved key, otherwise the signed-in user's own session. */
export function formApiAuth(
  store: VisStore,
  conn: VisRecord | null | undefined,
  baseUrl: string,
  organizationId: string | null | undefined,
  caller?: VisCaller,
): ConnectorAuthConfig | undefined {
  if (conn?.credentialRefId && conn.authType !== 'NONE' && baseUrl === String(conn.baseUrl || '')) {
    return savedKeyAuth(store, conn, baseUrl, organizationId);
  }
  if (caller && isOwnFormApi(baseUrl, caller.appHosts)) {
    return { type: 'BEARER_TOKEN', extra: { token: caller.authorization.replace(/^Bearer\s+/i, '') } };
  }
  return undefined;
}

const PATH_COLLECTIONS: Record<string, 'integrations' | 'connections' | 'executions' | 'deadLetters' | 'events'> = {
  integrations: 'integrations',
  connections: 'connections',
  executions: 'executions',
  'dead-letters': 'deadLetters',
  events: 'events',
};
const CONNECTION_KEYS = ['connectionId', 'sourceConnectionId', 'targetConnectionId'];

/**
 * Runs after SupabaseAuthGuard. Works out the caller's organization and refuses
 * any record named in the path, query or body that belongs to another one.
 */
@Injectable()
export class VisAccessGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(EntitlementsService) private readonly entitlements: EntitlementsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [context.getHandler(), context.getClass()])) {
      return true;
    }
    const req = context.switchToHttp().getRequest();
    if (!req.user?.id) throw new UnauthorizedException('Sign in required');
    const organizationId = await this.entitlements.getOrgIdForUser(req.user.id);
    if (!organizationId) throw new ForbiddenException('Your account is not linked to an organisation');

    this.assertOwned(req, organizationId);

    const appHosts = [req.headers.host, hostOf(process.env.PUBLIC_APP_URL), hostOf(process.env.CORS_ORIGIN)]
      .filter(Boolean)
      .map((host) => String(host).toLowerCase());
    req.visCaller = { organizationId, authorization: req.authHeader || req.headers.authorization, appHosts };
    return true;
  }

  private assertOwned(req: any, organizationId: string): void {
    const store = getVisStore();
    const visible = (collection: string, id: unknown) => {
      const row = store.get(collection as any, String(id));
      return !row || visibleTo(store, row, organizationId);
    };
    const refuse = () => {
      throw new NotFoundException('Not found');
    };

    const segments = String(req.path || '').split('/').filter(Boolean);
    for (let i = 0; i + 1 < segments.length; i += 1) {
      const collection = PATH_COLLECTIONS[segments[i].toLowerCase()];
      if (collection && !visible(collection, decodeURIComponent(segments[i + 1]))) refuse();
    }
    for (const source of [req.params, req.query, req.body]) {
      if (!source || typeof source !== 'object') continue;
      if (source.integrationId && !visible('integrations', source.integrationId)) refuse();
      if (source.executionId && !visible('executions', source.executionId)) refuse();
      for (const key of CONNECTION_KEYS) {
        if (source[key] && !visible('connections', source[key])) refuse();
      }
    }
  }
}
