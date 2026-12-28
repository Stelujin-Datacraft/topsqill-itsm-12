import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  HttpException,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  authorizeFormApi,
  formApiSegments,
  isFormApiHealth,
  logFormApiRequest,
} from '../engines/form-api.engine';
import { SupabaseService } from '../supabase/supabase.service';

export interface FormApiCaller {
  kind: 'user' | 'api_key';
  /** The user's own client (row-level rules apply), or the service client for an API key. */
  db: SupabaseClient;
  apiKeyId: string | null;
  organizationId: string;
  projectId: string | null;
  userId: string | null;
}

export const FormApiCallerParam = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): FormApiCaller => ctx.switchToHttp().getRequest().formApiCaller,
);

@Injectable()
export class FormApiGuard implements CanActivate {
  constructor(@Inject(SupabaseService) private readonly supabase: SupabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const res = context.switchToHttp().getResponse();
    const pathname = String(req.originalUrl || req.url || '/').split('?')[0];
    const segments = formApiSegments(pathname);
    if (isFormApiHealth(req.method, segments)) return true;

    const startedAt = Date.now();
    const serviceClient = this.supabase.getServiceClient();
    const result = await authorizeFormApi(
      {
        method: req.method,
        segments,
        authorization: req.headers.authorization,
        apiKey: req.headers['x-api-key'],
        clientIp: req.ip,
      },
      {
        serviceClient,
        getUser: (authorization: string) => this.supabase.getUserFromToken(authorization),
        getUserClient: (authorization: string) => this.supabase.getClientForUser(authorization),
      },
    );

    if (result.caller) {
      res.on('finish', () => {
        logFormApiRequest(serviceClient, result.caller, {
          endpoint: pathname,
          method: req.method,
          status: res.statusCode,
          durationMs: Date.now() - startedAt,
          clientIp: req.ip,
          userAgent: req.headers['user-agent'],
          error: result.ok ? null : result.message,
        }).catch((error) => console.error('[form-api] could not log request:', error?.message || error));
      });
    }
    if (!result.ok) {
      throw new HttpException(
        { success: false, message: result.message, error: { code: result.code, message: result.message } },
        result.status,
      );
    }
    req.formApiCaller = result.caller;
    return true;
  }
}
