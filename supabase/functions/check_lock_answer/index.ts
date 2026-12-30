// POST /functions/v1/check_lock_answer
// Scores one in-progress lock guess. Attempt caps match the lock itself,
// and the secret is never returned.

import { serve } from 'https://deno.land/std@0.203.0/http/server.ts';
import { errorResponse, getUserId, handleCors, jsonResponse, serviceClient } from '../_shared/http.ts';
import type { AttackModuleSeed } from '../_shared/attack-flow.ts';
import { deriveLockSolution, isVerifiableLockType, normalizeAnswer, verifyLockAnswer } from '../_shared/lock-solutions.ts';
import { colorCodeFeedback, combinationFeedback } from '../_shared/attack-challenge.ts';
import { RATE_LIMIT_WINDOW_MS, underRateLimit } from '../_shared/rate-limit.ts';

function attemptLimit(type: string, difficulty: number): number {
  if (type === 'keypad') return 2;
  if (type === 'colorcode') return Math.floor(8 - difficulty * 2);
  if (type === 'combination') return Math.max(5, 8 - Math.floor(difficulty * 3));
  if (type === 'pattern') return 1;
  return 1;
}

serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;
  if (req.method !== 'POST') return errorResponse('method_not_allowed', 405, req);

  const userId = await getUserId(req);
  if (!userId) return errorResponse('unauthorized', 401, req);

  let body: { attackId?: string; moduleIndex?: number; answer?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    return errorResponse('bad_json', req);
  }

  const attackId = typeof body.attackId === 'string' ? body.attackId : '';
  const moduleIndex = typeof body.moduleIndex === 'number' ? body.moduleIndex : -1;
  if (!attackId || moduleIndex < 0) return errorResponse('bad_request', req);

  const supabase = serviceClient();
  if (!(await underRateLimit(supabase, userId, 'check_lock_answer', 40))) {
    return errorResponse('rate_limited', 429, { retryAfterMs: RATE_LIMIT_WINDOW_MS }, req);
  }

  const { data: attack } = await supabase
    .from('attacks')
    .select('id, attacker_id, status, module_seeds, lock_progress')
    .eq('id', attackId)
    .maybeSingle();
  if (!attack || attack.attacker_id !== userId) return errorResponse('attack_not_found', 404, req);
  if (attack.status !== 'pending') return errorResponse('attack_not_pending', 409, req);

  const seeds: AttackModuleSeed[] = Array.isArray(attack.module_seeds) ? attack.module_seeds : [];
  const module = seeds.find((row) => row.index === moduleIndex);
  if (!module) return errorResponse('module_not_found', 404, req);

  const type = module.moduleType;
  if (!isVerifiableLockType(type)) return errorResponse('module_not_checkable', 400, req);

  const progress = (attack.lock_progress && typeof attack.lock_progress === 'object')
    ? attack.lock_progress as Record<string, { tries?: number }>
    : {};
  const key = String(moduleIndex);
  const tries = progress[key]?.tries ?? 0;
  const limit = attemptLimit(type, module.difficulty);
  if (tries >= limit) return errorResponse('no_tries_left', 409, req);

  progress[key] = { ...progress[key], tries: tries + 1 };
  await supabase.from('attacks').update({ lock_progress: progress }).eq('id', attackId);

  const expected = deriveLockSolution(type, module.seed, module.difficulty);
  const passed = verifyLockAnswer(type, module.seed, module.difficulty, body.answer);
  const guess = normalizeAnswer(body.answer) ?? [];
  const triesLeft = Math.max(0, limit - tries - 1);

  if (type === 'colorcode') {
    return jsonResponse({ passed, triesLeft, feedback: colorCodeFeedback(expected, guess) }, req);
  }
  if (type === 'combination') {
    return jsonResponse({ passed, triesLeft, feedback: combinationFeedback(expected, guess) }, req);
  }
  return jsonResponse({ passed, triesLeft }, req);
});
