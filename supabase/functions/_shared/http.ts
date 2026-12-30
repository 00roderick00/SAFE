// Small HTTP helpers reused across every Edge Function: CORS, JSON
// responses, structured errors, and an auth resolver that binds an
// incoming Authorization header to the caller's Supabase user id.

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const ALLOWED_ORIGIN = /^(https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?|https:\/\/([a-z0-9-]+\.)*(apps\.grok\.bot|vercel\.app))$/i;

export function corsHeaders(req?: Request): Record<string, string> {
  const origin = req?.headers.get('Origin') ?? '';
  const allow = origin && ALLOWED_ORIGIN.test(origin) ? origin : 'https://safe-vault.apps.grok.bot';
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers':
      'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

export const CORS_HEADERS = corsHeaders();

export function jsonResponse(body: unknown, status: number | Request = 200, req?: Request): Response {
  const request = status instanceof Request ? status : req;
  const code = typeof status === 'number' ? status : 200;
  return new Response(JSON.stringify(body), {
    status: code,
    headers: { ...corsHeaders(request), 'Content-Type': 'application/json' },
  });
}

export function errorResponse(
  code: string,
  status: number | Request = 400,
  extra?: Record<string, unknown> | Request,
  req?: Request,
): Response {
  const request = req ?? (status instanceof Request ? status : extra instanceof Request ? extra : undefined);
  const httpStatus = typeof status === 'number' ? status : 400;
  const details = extra && !(extra instanceof Request) ? extra : undefined;
  return jsonResponse({ error: code, ...details }, httpStatus, request);
}

export function handleCors(req: Request): Response | null {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders(req) });
  }
  return null;
}

/**
 * Service-role client: bypasses RLS. Only for Edge Function use.
 * The service_role key must NEVER be shipped to the client.
 */
export function serviceClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('missing_supabase_env');
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/**
 * Resolve the caller's user id from the incoming Authorization
 * header. Returns null if missing/invalid — the Edge Function should
 * respond with 401 in that case.
 */
export async function getUserId(req: Request): Promise<string | null> {
  const auth = req.headers.get('Authorization');
  if (!auth || !auth.startsWith('Bearer ')) return null;

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !anonKey) return null;

  // Cheap userinfo call — uses the anon key + user JWT.
  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: auth } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await userClient.auth.getUser();
  if (error || !data.user) return null;
  return data.user.id;
}
