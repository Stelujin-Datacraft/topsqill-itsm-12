import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  authorizeFormApi,
  corsHeaders,
  errorResponse,
  formApiSegments,
  handleFormApiRequest,
  isFormApiHealth,
  logFormApiRequest,
} from './handler.ts';

const url = Deno.env.get('SUPABASE_URL')!;
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const serviceClient = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const getUserClient = (authorization: string) => createClient(url, anonKey, {
  global: { headers: { Authorization: authorization } },
  auth: { autoRefreshToken: false, persistSession: false },
});

const getUser = async (authorization: string) => {
  const { data, error } = await serviceClient.auth.getUser(authorization.replace(/^Bearer\s+/i, ''));
  return error ? null : data.user;
};

// The gateway appends the address it saw, so only the last entry cannot be forged by the caller.
const clientIpOf = (req: Request) => (
  (req.headers.get('x-forwarded-for') || '').split(',').pop()?.trim() || null
);

// supabase/config.toml keeps verify_jwt off because API keys are not JWTs; the check is here instead.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });

  const { pathname } = new URL(req.url);
  const segments = formApiSegments(pathname);
  if (isFormApiHealth(req.method, segments)) return handleFormApiRequest(req, null);

  const startedAt = Date.now();
  const clientIp = clientIpOf(req);
  try {
    const result = await authorizeFormApi({
      method: req.method,
      segments,
      authorization: req.headers.get('authorization'),
      apiKey: req.headers.get('x-api-key'),
      clientIp,
    }, { serviceClient, getUser, getUserClient });

    const response = result.ok
      ? await handleFormApiRequest(req, result.caller)
      : errorResponse(result.code, result.message, result.status);

    await logFormApiRequest(serviceClient, result.caller, {
      endpoint: pathname,
      method: req.method,
      status: response.status,
      durationMs: Date.now() - startedAt,
      clientIp,
      userAgent: req.headers.get('user-agent'),
      error: result.ok ? null : result.message,
    }).catch((error: Error) => console.error('Could not log request:', error.message));
    return response;
  } catch (error) {
    console.error('Unhandled error:', error);
    return errorResponse('INTERNAL_ERROR', 'An unexpected error occurred', 500);
  }
});
