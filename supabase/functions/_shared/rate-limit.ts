const RATE_WINDOW_MS = 60 * 60 * 1000;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function underRateLimit(supabase: { from: (table: string) => any }, userId: string, endpoint: string, limit: number): Promise<boolean> {
  const now = Date.now();
  const { data: row } = await supabase
    .from('api_rate_limits')
    .select('window_start, hits')
    .eq('user_id', userId)
    .eq('endpoint', endpoint)
    .maybeSingle();

  const windowStart = row?.window_start ? new Date(row.window_start).getTime() : 0;
  const fresh = now - windowStart > RATE_WINDOW_MS;
  const hits = fresh ? 0 : (row?.hits ?? 0);
  if (hits >= limit) return false;

  await supabase.from('api_rate_limits').upsert(
    {
      user_id: userId,
      endpoint,
      window_start: fresh ? new Date(now).toISOString() : new Date(windowStart).toISOString(),
      hits: hits + 1,
    },
    { onConflict: 'user_id,endpoint' },
  );
  return true;
}

export const RATE_LIMIT_WINDOW_MS = RATE_WINDOW_MS;
