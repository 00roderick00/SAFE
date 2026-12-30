// POST /functions/v1/publish_lock
// A player-made lock goes live only after the creator submits the
// seed-derived solution and the solve time meets the human floor.

import { serve } from 'https://deno.land/std@0.203.0/http/server.ts';
import { errorResponse, getUserId, handleCors, jsonResponse, serviceClient } from '../_shared/http.ts';
import { verifyLockAnswer, isVerifiableLockType } from '../_shared/lock-solutions.ts';
import { ECONOMY } from '../_shared/constants.ts';

serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;
  if (req.method !== 'POST') return errorResponse('method_not_allowed', 405, req);
  const userId = await getUserId(req);
  if (!userId) return errorResponse('unauthorized', 401, req);

  const body = await req.json() as { lockId?: string; answer?: string | number[]; timeSpentMs?: number };
  const supabase = serviceClient();
  const { data: lock } = await supabase.from('player_locks').select('*').eq('id', body.lockId ?? '').eq('owner_id', userId).maybeSingle();
  if (!lock) return errorResponse('lock_missing', 404, req);
  if (!isVerifiableLockType(lock.lock_type)) return errorResponse('lock_not_verifiable', 409, req);

  const floor = ECONOMY.solveFloorMs[lock.lock_type as keyof typeof ECONOMY.solveFloorMs] ?? ECONOMY.solveFloorMs.custom;
  if ((body.timeSpentMs ?? 0) < floor) return errorResponse('below_solve_floor', 422, req);
  if (!verifyLockAnswer(lock.lock_type, lock.seed, lock.difficulty, body.answer)) {
    return errorResponse('creator_solution_mismatch', 422, req);
  }

  await supabase.from('player_locks').update({ live: true }).eq('id', lock.id);
  return jsonResponse({ live: true, lockId: lock.id }, req);
});
