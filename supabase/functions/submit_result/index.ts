// POST /functions/v1/submit_result
//
// Body: {
//   attackId: string,
//   results: Array<{ moduleIndex, moduleType, score, passed, timeSpent, inputTrace? }>
// }
//
// Server:
//   1. Loads the attack + its seeds/loadout.
//   2. If already resolved, returns the current state (idempotent).
//   3. VERIFIES the outcome server-side (verifyAttack): DSL modules are
//      decided by deterministic replay of the client's input trace from
//      the issued seed; non-DSL modules fall back to plausibility. The
//      client's self-reported passed/score is NOT trusted for wins.
//   4. Computes loot/royalty/insurance, then commits EVERYTHING —
//      results + ledger + plays + insurance + status — in one atomic
//      RPC (settle_attack). If the commit can't happen, we return an
//      error instead of a fake "won".

import { serve } from 'https://deno.land/std@0.203.0/http/server.ts';
import {
  errorResponse,
  getUserId,
  handleCors,
  jsonResponse,
  serviceClient,
} from '../_shared/http.ts';
import { computeCreatorRoyalty, computeLootSplit, type AttackModuleSeed } from '../_shared/attack-flow.ts';
import { verifyAttack, type SubmittedResultV } from '../_shared/verify.ts';
import { isRaidReadyLoadout } from '../_shared/lock-solutions.ts';
import { ECONOMY } from '../_shared/constants.ts';
import { firstWinBonusDue, utcDay } from '../_shared/daily.ts';
import type { SecurityLoadout } from '../_shared/types.ts';

interface SubmitBody {
  attackId: string;
  results: SubmittedResultV[];
}

interface LedgerEntry {
  user_id: string | null;
  delta: number;
  reason: string;
  ref_type: string;
  ref_id: string | null;
}

// deno-lint-ignore no-explicit-any
async function resolvedPayload(supabase: any, attack: any, userId: string) {
  const { data: rows } = await supabase
    .from('attack_results')
    .select('module_index, score, passed')
    .eq('attack_id', attack.id)
    .order('module_index', { ascending: true });
  const { data: newSafe } = await supabase
    .from('safes')
    .select('balance')
    .eq('owner_id', userId)
    .maybeSingle();
  return jsonResponse({
    attackId: attack.id,
    status: attack.status,
    loot: attack.loot ?? 0,
    platformFee: attack.platform_fee ?? 0,
    stake: attack.stake,
    newBalance: newSafe?.balance ?? null,
    modules: (rows ?? []).map((r: { module_index: number; score: number; passed: boolean }) => ({
      moduleIndex: r.module_index,
      score: r.score,
      passed: r.passed,
    })),
    idempotent: true,
  });
}

serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;
  if (req.method !== 'POST') return errorResponse('method_not_allowed', 405, req);

  const userId = await getUserId(req);
  if (!userId) return errorResponse('unauthorized', 401, req);

  let body: SubmitBody;
  try {
    body = await req.json();
  } catch {
    return errorResponse('bad_json', req);
  }
  if (!body?.attackId || !Array.isArray(body.results)) {
    return errorResponse('bad_body', req);
  }

  const supabase = serviceClient();

  const { data: attack, error: attackErr } = await supabase
    .from('attacks')
    .select('*')
    .eq('id', body.attackId)
    .maybeSingle();
  if (attackErr || !attack) return errorResponse('attack_not_found', 404, req);
  if (attack.attacker_id !== userId) return errorResponse('not_your_attack', 403, req);

  // Idempotency: already resolved? Return the current state.
  if (attack.status !== 'pending') {
    return await resolvedPayload(supabase, attack, userId);
  }

  const loadout: SecurityLoadout = attack.loadout_snapshot;
  const moduleSeeds: AttackModuleSeed[] = Array.isArray(attack.module_seeds) ? attack.module_seeds : [];
  const expectedModules = loadout.modules.length;

  if (body.results.length > expectedModules) {
    return errorResponse('too_many_results', 400, {
      expected: expectedModules,
      received: body.results.length,
    });
  }

  // ------- Server-side verification (P0.1) ------------------------
  const verified = verifyAttack(attack.id, loadout, moduleSeeds, body.results);
  if (!verified.ok) {
    const httpStatus = verified.error === 'implausible_result' ? 422 : 400;
    return errorResponse(verified.error, httpStatus, { at: verified.at, reason: verified.reason }, req);
  }

  // Strip the internal `method`/`reason` fields — attack_results only
  // stores the 5 columns settle_attack inserts.
  const resultRows = verified.rows.map((r) => ({
    module_index: r.module_index,
    module_type: r.module_type,
    score: r.score,
    passed: r.passed,
    time_spent_ms: r.time_spent_ms,
  }));

  // Determine outcome + defender for loot math. Raids steal valuables.
  let defenderValuables = 0;
  let defenderOwnerId: string | null = null;
  let defenderTier = 1;
  let lostLast24h = 0;
  if (attack.is_bot_target) {
    defenderValuables = attack.bot_target?.balance ?? 0;
    if (!defenderValuables) defenderValuables = 1500;
  } else if (attack.defender_safe_id) {
    const { data: def } = await supabase
      .from('safes')
      .select('valuables, balance, owner_id, safe_tier')
      .eq('id', attack.defender_safe_id)
      .maybeSingle();
    defenderValuables = def?.valuables ?? def?.balance ?? 0;
    defenderOwnerId = def?.owner_id ?? null;
    defenderTier = def?.safe_tier ?? 1;
    if (defenderOwnerId) {
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data: losses } = await supabase
        .from('valuables_ledger')
        .select('delta')
        .eq('user_id', defenderOwnerId)
        .eq('reason', 'raid_loss')
        .gte('created_at', since);
      lostLast24h = (losses ?? []).reduce(
        (sum: number, row: { delta: number }) => sum + Math.max(0, -row.delta),
        0,
      );
    }
  }

  const { potentialLoot, attackerReceives, platformReceives, defenderLoses } =
    computeLootSplit(defenderValuables, defenderTier, lostLast24h);

  // ------- Version-skew void (never charge for our deploy skew) ----
  // The attack contains a lock this client build cannot render, so the
  // player was shown an error instead of a game. Void the attack and
  // REFUND the stake. This is not exploitable: loot is 0 and no
  // defender balance moves, so forcing a void gains an attacker nothing
  // — it is strictly worse for them than a real win and identical to
  // never having attacked. The decision uses the SERVER's own loadout
  // snapshot, not a client claim, so it cannot be triggered on demand.
  if (verified.unsupportedCount > 0) {
    const refundLedger: LedgerEntry[] = [
      { user_id: userId, delta: attack.stake, reason: 'attack_void_refund', ref_type: 'attack', ref_id: attack.id },
    ];
    const { data: voidBalance, error: voidErr } = await supabase.rpc('settle_attack', {
      p_attack_id: attack.id,
      p_status: 'abandoned',
      p_loot: 0,
      p_platform_fee: 0,
      p_result_rows: resultRows,
      p_ledger: refundLedger,
      p_play_game_ids: [],
      p_insurance_policy_id: null,
      p_insurance_new_claims: null,
      p_valuables_ledger: [],
      p_mark_cooldown: !attack.is_bot_target,
    });
    if (voidErr) {
      if (voidErr.message?.includes('attack_not_pending')) {
        const { data: fresh } = await supabase.from('attacks').select('*').eq('id', attack.id).maybeSingle();
        if (fresh) return await resolvedPayload(supabase, fresh, userId);
      }
      return errorResponse('settlement_failed', 500, { detail: voidErr.message }, req);
    }
    return jsonResponse({
      attackId: attack.id,
      status: 'voided',
      loot: 0,
      platformFee: 0,
      stake: attack.stake,
      stakeRefunded: attack.stake,
      newBalance: voidBalance ?? null,
      modules: verified.rows.map((r) => ({ moduleIndex: r.module_index, score: r.score, passed: r.passed })),
      verification: {
        verifiableCount: verified.verifiableCount,
        forcedLoss: false,
        voided: true,
        unsupportedTypes: verified.unsupportedTypes,
      },
      idempotent: false,
    });
  }

  const clientWon = verified.allPassed && verified.submittedCount === expectedModules;
  // Every raid lock must be server-verifiable. A mixed or practice-only
  // loadout cannot be breached, even if the client reports a clean sweep.
  const raidReady = isRaidReadyLoadout(loadout);
  const noVerifiableLock = !raidReady;
  const status: 'won' | 'lost' = clientWon && raidReady ? 'won' : 'lost';
  const loot = status === 'won' ? potentialLoot : 0;
  const platformFee = status === 'won' ? platformReceives : 0;

  // ------- Build the atomic ledger batch --------------------------
  const ledger: LedgerEntry[] = [];
  const valuablesLedger: { user_id: string; delta: number; reason: string; ref_type: string; ref_id: string }[] = [];
  const insurancePolicyId: string | null = null;
  const insuranceNewClaims: number | null = null;

  if (status === 'won') {
    // A successful raid returns the token stake. Only a failed raid loses it.
    if (attack.stake > 0) {
      ledger.push({ user_id: userId, delta: attack.stake, reason: 'attack_stake_return', ref_type: 'attack', ref_id: attack.id });
    }
    // Stolen goods are valuables. 25% are destroyed; the raider keeps 75%.
    // Bot raids mint the raider's share because bots have no vault row.
    if (attackerReceives > 0) {
      valuablesLedger.push({ user_id: userId, delta: attackerReceives, reason: 'raid_loot', ref_type: 'attack', ref_id: attack.id });
    }
    if (!attack.is_bot_target && defenderOwnerId && defenderLoses > 0) {
      valuablesLedger.push({ user_id: defenderOwnerId, delta: -defenderLoses, reason: 'raid_loss', ref_type: 'attack', ref_id: attack.id });
    }
  } else {
    // Failed raid: the stake (tokens) goes to the defender.
    if (!attack.is_bot_target && defenderOwnerId) {
      ledger.push({ user_id: defenderOwnerId, delta: attack.stake, reason: 'defense_fee', ref_type: 'attack', ref_id: attack.id });
    } else {
      ledger.push({ user_id: null, delta: attack.stake, reason: 'platform_cut', ref_type: 'attack', ref_id: attack.id });
    }
  }

  // ------- Creator royalties (Phase 3A; loss floor from P1) --------
  const customGameIds = Array.from(
    new Set(
      loadout.modules
        .map((m: { customGameId?: string }) => m.customGameId)
        .filter((v): v is string => typeof v === 'string' && v.length > 0)
    )
  );
  let royaltyPaidPerCreator = 0;
  let royaltyPaidTotal = 0;
  const playGameIds: string[] = [];
  if (customGameIds.length > 0) {
    const { data: games } = await supabase
      .from('custom_games')
      .select('id, creator_id, status')
      .in('id', customGameIds);
    const liveGames = (games ?? []).filter((g: { status: string }) => g.status === 'live');
    for (const g of liveGames) playGameIds.push((g as { id: string }).id);

    const distinctCreators = Array.from(
      new Set(liveGames.map((g: { creator_id: string }) => g.creator_id))
    );
    if (distinctCreators.length > 0) {
      const royalty = computeCreatorRoyalty({
        outcome: status,
        stake: attack.stake,
        platformReceivesOnWin: platformReceives,
        distinctCreators: distinctCreators.length,
      });
      // Don't pay the attacker a royalty on their own equipped game.
      const paidCreators = distinctCreators.filter((c) => c !== userId);
      if (royalty.perCreator > 0 && paidCreators.length > 0) {
        royaltyPaidPerCreator = royalty.perCreator;
        royaltyPaidTotal = royalty.perCreator * paidCreators.length;
        for (const creatorId of paidCreators) {
          ledger.push({ user_id: creatorId, delta: royalty.perCreator, reason: 'creator_royalty', ref_type: 'attack', ref_id: attack.id });
        }
        // Platform funds the royalty pool (keeps the ledger balanced).
        ledger.push({ user_id: null, delta: -royaltyPaidTotal, reason: 'creator_royalty', ref_type: 'attack', ref_id: attack.id });
      }
    }
  }

  // ------- Atomic commit (P0.2) -----------------------------------
  const { data: newBalance, error: settleErr } = await supabase.rpc('settle_attack', {
    p_attack_id: attack.id,
    p_status: status,
    p_loot: loot,
    p_platform_fee: platformFee,
    p_result_rows: resultRows,
    p_ledger: ledger,
    p_play_game_ids: playGameIds,
      p_insurance_policy_id: insurancePolicyId,
      p_insurance_new_claims: insuranceNewClaims,
      p_valuables_ledger: valuablesLedger,
      p_mark_cooldown: !attack.is_bot_target,
      p_shield_seconds: status === 'won' && !attack.is_bot_target ? ECONOMY.valuables.shieldSeconds : 0,
      p_revenge_attacker: status === 'won' && !attack.is_bot_target ? userId : null,
      p_revenge_defender: status === 'won' && !attack.is_bot_target ? defenderOwnerId : null,
      p_revenge_seconds: status === 'won' && !attack.is_bot_target ? ECONOMY.valuables.revengeWindowSeconds : 0,
    });
  if (!settleErr) {
    const cracked = verified.rows.filter((r) => r.passed).length;
    await supabase.from('attacks').update({
      locks_cracked: cracked,
      lock_count: loadout.modules.length,
    }).eq('id', attack.id);
    if (status === 'won') {
      const { data: safe } = await supabase
        .from('safes')
        .select('id, last_first_win_on')
        .eq('owner_id', userId)
        .maybeSingle();
      if (safe && firstWinBonusDue(safe.last_first_win_on)) {
        await supabase.rpc('insert_valuables_ledger', {
          p_user_id: userId,
          p_delta: ECONOMY.daily.firstWinBonusValuables,
          p_reason: 'first_win_bonus',
          p_ref_type: 'attack',
          p_ref_id: attack.id,
        });
        await supabase.from('safes').update({ last_first_win_on: utcDay() }).eq('id', safe.id);
      }
    }
  }

  if (settleErr) {
    // A concurrent submit resolved it first → return the resolved state.
    if (settleErr.message?.includes('attack_not_pending')) {
      const { data: fresh } = await supabase.from('attacks').select('*').eq('id', attack.id).maybeSingle();
      if (fresh) return await resolvedPayload(supabase, fresh, userId);
    }
    return errorResponse('settlement_failed', 500, { detail: settleErr.message }, req);
  }

  return jsonResponse({
    attackId: attack.id,
    status,
    loot,
    platformFee,
    stake: attack.stake,
    newBalance: newBalance ?? null,
    modules: verified.rows.map((r) => ({
      moduleIndex: r.module_index,
      score: r.score,
      passed: r.passed,
    })),
    creatorRoyalty: {
      perCreator: royaltyPaidPerCreator,
      total: royaltyPaidTotal,
      customGameIds,
    },
    verification: {
      verifiableCount: verified.verifiableCount,
      // A client-side win was overridden to a loss because the safe had
      // no server-verifiable lock (composition guarantee).
      forcedLoss: clientWon && noVerifiableLock,
    },
    idempotent: false,
  });
});
