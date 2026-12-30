// POST /functions/v1/play_lock
// Returns only the live cue for the current lock: the pattern to watch,
// or the single dial step in play. Never returns seeds or later steps.

import { serve } from 'https://deno.land/std@0.203.0/http/server.ts';
import { errorResponse, getUserId, handleCors, jsonResponse, serviceClient } from '../_shared/http.ts';
import type { AttackModuleSeed } from '../_shared/attack-flow.ts';
import { derivePatternSolution, patternLockSpec, createDialCode, safeDialSpec } from '../_shared/lock-puzzles.ts';

serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;
  if (req.method !== 'POST') return errorResponse('method_not_allowed', 405, req);

  const userId = await getUserId(req);
  if (!userId) return errorResponse('unauthorized', 401, req);

  let body: { attackId?: string; moduleIndex?: number; position?: number; direction?: 'cw' | 'ccw' } = {};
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
    .select('id, attacker_id, status, module_seeds, lock_progress')
    .eq('id', attackId)
    .maybeSingle();
  if (!attack || attack.attacker_id !== userId) return errorResponse('attack_not_found', 404, req);
  if (attack.status !== 'pending') return errorResponse('attack_not_pending', 409, req);

  const seeds: AttackModuleSeed[] = Array.isArray(attack.module_seeds) ? attack.module_seeds : [];
  const module = seeds.find((row) => row.index === moduleIndex);
  if (!module) return errorResponse('module_not_found', 404, req);

  const progress = (attack.lock_progress && typeof attack.lock_progress === 'object')
    ? attack.lock_progress as Record<string, { step?: number; revealed?: boolean }>
    : {};
  const key = String(moduleIndex);
  const state = progress[key] ?? {};

  if (module.moduleType === 'pattern') {
    if (state.revealed) return errorResponse('pattern_already_shown', 409, req);
    const { gridSize } = patternLockSpec(module.difficulty);
    progress[key] = { ...state, revealed: true };
    await supabase.from('attacks').update({ lock_progress: progress }).eq('id', attackId);
    return jsonResponse({
      gridSize,
      pattern: derivePatternSolution(module.seed, module.difficulty),
    }, req);
  }

  if (module.moduleType === 'safedial') {
    const { steps, dialNumbers } = safeDialSpec(module.difficulty);
    const code = createDialCode(module.seed || 'dial-preview', steps, dialNumbers);
    const step = state.step ?? 0;
    if (typeof body.position === 'number' && (body.direction === 'cw' || body.direction === 'ccw')) {
      const target = code[step];
      if (!target) return jsonResponse({ done: true, step, total: steps }, req);
      const hit = body.direction === target.direction && body.position === target.num;
      const nextStep = hit ? step + 1 : step;
      progress[key] = { ...state, step: nextStep };
      await supabase.from('attacks').update({ lock_progress: progress }).eq('id', attackId);
      const next = code[nextStep];
      return jsonResponse({
        hit,
        done: nextStep >= steps,
        step: nextStep,
        total: steps,
        current: next ? { direction: next.direction, num: next.num } : null,
      }, req);
    }
    const current = code[step];
    return jsonResponse({
      step,
      total: steps,
      current: current ? { direction: current.direction, num: current.num } : null,
    }, req);
  }

  return errorResponse('module_not_playable', 400, req);
});
