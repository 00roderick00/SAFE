// POST /functions/v1/check_lock_answer
// Scores one in-progress lock guess without returning the secret or seed.

import { serve } from 'https://deno.land/std@0.203.0/http/server.ts';
import { errorResponse, getUserId, handleCors, jsonResponse, serviceClient } from '../_shared/http.ts';
import type { AttackModuleSeed } from '../_shared/attack-flow.ts';
import { deriveLockSolution, isVerifiableLockType, normalizeAnswer, verifyLockAnswer } from '../_shared/lock-solutions.ts';
import { colorCodeFeedback, combinationFeedback } from '../_shared/attack-challenge.ts';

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
  const { data: attack } = await supabase
    .from('attacks')
    .select('id, attacker_id, status, module_seeds')
    .eq('id', attackId)
    .maybeSingle();
  if (!attack || attack.attacker_id !== userId) return errorResponse('attack_not_found', 404, req);
  if (attack.status !== 'pending') return errorResponse('attack_not_pending', 409, req);

  const seeds: AttackModuleSeed[] = Array.isArray(attack.module_seeds) ? attack.module_seeds : [];
  const module = seeds.find((row) => row.index === moduleIndex);
  if (!module) return errorResponse('module_not_found', 404, req);

  const type = module.moduleType;
  if (!isVerifiableLockType(type)) return errorResponse('module_not_checkable', 400, req);

  const expected = deriveLockSolution(type, module.seed, module.difficulty);
  const passed = verifyLockAnswer(type, module.seed, module.difficulty, body.answer);
  const guess = normalizeAnswer(body.answer) ?? [];

  if (type === 'colorcode') {
    return jsonResponse({ passed, feedback: colorCodeFeedback(expected, guess) }, req);
  }
  if (type === 'combination') {
    return jsonResponse({ passed, feedback: combinationFeedback(expected, guess) }, req);
  }
  return jsonResponse({ passed }, req);
});
