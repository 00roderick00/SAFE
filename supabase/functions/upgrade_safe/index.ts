// POST /functions/v1/upgrade_safe
// Spends valuables to raise the safe one tier. No wait timer.

import { serve } from 'https://deno.land/std@0.203.0/http/server.ts';
import { errorResponse, getUserId, handleCors, jsonResponse, serviceClient } from '../_shared/http.ts';
import { levelFromXp, upgradeCheck } from '../_shared/progression.ts';
import { lockSlotsForTier } from '../_shared/economy.ts';

serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;
  if (req.method !== 'POST') return errorResponse('method_not_allowed', 405, req);
  const userId = await getUserId(req);
  if (!userId) return errorResponse('unauthorized', 401, req);

  const supabase = serviceClient();
  const { data: safe } = await supabase
    .from('safes')
    .select('id, valuables, safe_tier, xp')
    .eq('owner_id', userId)
    .maybeSingle();
  if (!safe) return errorResponse('safe_missing', 404, req);

  const check = upgradeCheck({
    tier: safe.safe_tier ?? 1,
    level: levelFromXp(safe.xp ?? 0),
    valuables: safe.valuables ?? 0,
  });
  if (!check.ok) return errorResponse(check.reason, 409, req);

  const currentValuables = safe.valuables ?? 0;
  const { data: updated, error } = await supabase
    .from('safes')
    .update({ valuables: currentValuables - check.cost, safe_tier: check.nextTier })
    .eq('id', safe.id)
    .eq('safe_tier', safe.safe_tier ?? 1)
    .eq('valuables', currentValuables)
    .select('id')
    .maybeSingle();
  if (error) return errorResponse('upgrade_failed', 500, req);
  if (!updated) return errorResponse('upgrade_conflict', 409, req);

  return jsonResponse({
    tier: check.nextTier,
    valuables: (safe.valuables ?? 0) - check.cost,
    lockSlots: lockSlotsForTier(check.nextTier),
  }, req);
});
