// POST /functions/v1/practice_defence
//
// First-session defence. After a player's first won raid, this settles
// one scripted bot raid that their locks repel. It runs once, only while
// the safe is exposed, and it is server-settled: the client cannot mark
// the defence as held.

import { serve } from 'https://deno.land/std@0.203.0/http/server.ts';
import {
  errorResponse,
  getUserId,
  handleCors,
  jsonResponse,
  serviceClient,
} from '../_shared/http.ts';

serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;
  if (req.method !== 'POST') return errorResponse('method_not_allowed', 405, req);

  const userId = await getUserId(req);
  if (!userId) return errorResponse('unauthorized', 401, req);

  const supabase = serviceClient();
  const { data: safe } = await supabase
    .from('safes')
    .select('id, exposed_until, first_defence_held, security_loadout, balance')
    .eq('owner_id', userId)
    .maybeSingle();
  if (!safe) return errorResponse('safe_missing', 404, req);
  if (safe.first_defence_held) return jsonResponse({ alreadyHeld: true }, req);
  if (!safe.exposed_until || Date.parse(safe.exposed_until) <= Date.now()) {
    return errorResponse('not_exposed', 409, req);
  }

  const lockCount = Array.isArray(safe.security_loadout?.modules) ? safe.security_loadout.modules.length : 0;
  const attackId = crypto.randomUUID();
  const stake = 20;
  const { error: insertErr } = await supabase.from('attacks').insert({
    id: attackId,
    attacker_id: userId,
    defender_safe_id: safe.id,
    is_bot_target: true,
    bot_target: { handle: 'Drill Raider', practiceDefence: true },
    stake,
    status: 'lost',
    loot: 0,
    platform_fee: 0,
    loadout_snapshot: safe.security_loadout,
    locks_cracked: Math.max(0, lockCount - 1),
    lock_count: lockCount,
    resolved_at: new Date().toISOString(),
  });
  if (insertErr) return errorResponse('practice_defence_failed', 500, { detail: insertErr.message }, req);

  await supabase.from('safes').update({ first_defence_held: true }).eq('id', safe.id);

  return jsonResponse({
    alreadyHeld: false,
    attackId,
    attackerHandle: 'Drill Raider',
    status: 'lost',
    locksCracked: Math.max(0, lockCount - 1),
    lockCount,
    feeEarned: stake,
  });
});
