// Player State Store with localStorage persistence

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { PlayerState, SecurityModule, InsurancePolicy, ModuleType } from '../types';
import { ECONOMY, MODULE_CONFIG } from '../game/constants';
import { calculateSecurityScore } from '../game/economy';
import { isRetiredModuleType, migratePracticeOnlyLoadout, migrateRetiredLoadout } from '../game/roster';
import { getUnlockTier } from '../game/progression';

interface PlayerStore extends PlayerState {
  // Actions
  setUsername: (username: string) => void;
  depositTokens: (amount: number) => void;
  withdrawTokens: (amount: number) => boolean;
  addEarnings: (amount: number) => void;
  recordLoss: (amount: number) => void;
  updateSecurityModule: (index: number, module: SecurityModule) => void;
  addSecurityModule: (module: SecurityModule) => void;
  removeSecurityModule: (index: number) => void;
  reorderSecurityModules: (fromIndex: number, toIndex: number) => void;
  setModuleDifficulty: (index: number, difficulty: number) => void;
  setModuleType: (index: number, type: ModuleType) => void;
  purchaseInsurance: (policy: InsurancePolicy) => void;
  consumeInsuranceClaim: () => void;
  clearInsurance: () => void;
  enterHeistMode: () => void;
  exitHeistMode: () => void;
  recordSuccessfulDefense: () => void;
  recordSuccessfulHeist: () => void;
  recordCompletedHeist: () => void;
  setProgressionFromServer: (completedHeists: number, successfulHeists: number) => void;
  markTierAnnounced: (tier: number) => void;
  completeOnboarding: () => void;
  updateRiskRating: (delta: number) => void;
  resetPlayer: () => void;
}

const createDefaultModule = (type: ModuleType, index: number): SecurityModule => {
  const config = MODULE_CONFIG[type];
  return {
    id: `module-${index}-${Date.now()}`,
    type,
    difficulty: 0.3,
    weight: config.baseWeight,
    name: config.name,
    description: config.description,
  };
};

const createDefaultLoadout = () => {
  // Tier-0 defaults (TACTILE-REDESIGN §3): the three simplest tap games.
  // Keypad stays in slot 0 so every default safe has a server-verifiable
  // lock (composition guarantee, PROGRESS-SECURITY.md).
  const modules = [
    createDefaultModule('keypad', 0),
    createDefaultModule('pattern', 1),
    createDefaultModule('combination', 2),
  ];

  return {
    modules,
    effectiveScore: calculateSecurityScore({ modules, effectiveScore: 0 }),
  };
};

const initialState: PlayerState = {
  id: `player-${Date.now()}`,
  username: '',
  safeBalance: ECONOMY.startingBalance,
  valuables: ECONOMY.startingValuables,
  securityLoadout: createDefaultLoadout(),
  insurancePolicy: null,
  riskRating: ECONOMY.startingRiskRating,
  heistModeActive: false,
  heistModeExpiresAt: null,
  totalEarnings: 0,
  totalLosses: 0,
  successfulDefenses: 0,
  successfulHeists: 0,
  completedHeists: 0,
  lastAnnouncedTier: 0,
  lastActiveAt: Date.now(),
  onboardingCompleted: false,
};

export const usePlayerStore = create<PlayerStore>()(
  persist(
    (set, get) => ({
      ...initialState,

      setUsername: (username) => set({ username }),

      depositTokens: (amount) =>
        set((state) => ({
          safeBalance: state.safeBalance + amount,
        })),

      withdrawTokens: (amount) => {
        const state = get();
        if (state.safeBalance < amount) return false;
        set({ safeBalance: state.safeBalance - amount });
        return true;
      },

      addEarnings: (amount) =>
        set((state) => ({
          safeBalance: state.safeBalance + amount,
          totalEarnings: state.totalEarnings + amount,
        })),

      recordLoss: (amount) =>
        set((state) => ({
          safeBalance: Math.max(ECONOMY.principalFloor, state.safeBalance - amount),
          totalLosses: state.totalLosses + amount,
        })),

      updateSecurityModule: (index, module) =>
        set((state) => {
          const newModules = [...state.securityLoadout.modules];
          newModules[index] = module;
          const newLoadout = {
            modules: newModules,
            effectiveScore: calculateSecurityScore({ modules: newModules, effectiveScore: 0 }),
          };
          return { securityLoadout: newLoadout };
        }),

      addSecurityModule: (module) =>
        set((state) => {
          if (state.securityLoadout.modules.length >= ECONOMY.maxModules) return state;
          const newModules = [...state.securityLoadout.modules, module];
          const newLoadout = {
            modules: newModules,
            effectiveScore: calculateSecurityScore({ modules: newModules, effectiveScore: 0 }),
          };
          return { securityLoadout: newLoadout };
        }),

      removeSecurityModule: (index) =>
        set((state) => {
          const newModules = state.securityLoadout.modules.filter((_, i) => i !== index);
          const newLoadout = {
            modules: newModules,
            effectiveScore: calculateSecurityScore({ modules: newModules, effectiveScore: 0 }),
          };
          return { securityLoadout: newLoadout };
        }),

      reorderSecurityModules: (fromIndex, toIndex) =>
        set((state) => {
          if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= state.securityLoadout.modules.length || toIndex >= state.securityLoadout.modules.length) return state;
          const newModules = [...state.securityLoadout.modules];
          const [moved] = newModules.splice(fromIndex, 1);
          newModules.splice(toIndex, 0, moved);
          return {
            securityLoadout: {
              modules: newModules,
              effectiveScore: calculateSecurityScore({ modules: newModules, effectiveScore: 0 }),
            },
          };
        }),

      setModuleDifficulty: (index, difficulty) =>
        set((state) => {
          const newModules = [...state.securityLoadout.modules];
          newModules[index] = { ...newModules[index], difficulty };
          const newLoadout = {
            modules: newModules,
            effectiveScore: calculateSecurityScore({ modules: newModules, effectiveScore: 0 }),
          };
          return { securityLoadout: newLoadout };
        }),

      setModuleType: (index, type) =>
        set((state) => {
          const config = MODULE_CONFIG[type as keyof typeof MODULE_CONFIG];
          // Retired types can't be newly equipped (tactile redesign);
          // existing loadouts are migrated by migrateRetiredLoadout.
          if (!config || isRetiredModuleType(type)) return state;

          const newModules = [...state.securityLoadout.modules];
          const existingModule = newModules[index];
          newModules[index] = {
            ...existingModule,
            type,
            name: config.name,
            description: config.description,
            weight: config.baseWeight,
          };
          const newLoadout = {
            modules: newModules,
            effectiveScore: calculateSecurityScore({ modules: newModules, effectiveScore: 0 }),
          };
          return { securityLoadout: newLoadout };
        }),

      purchaseInsurance: (policy) =>
        set((state) => ({
          safeBalance: state.safeBalance - policy.premium,
          insurancePolicy: policy,
        })),

      consumeInsuranceClaim: () =>
        set((state) => {
          if (!state.insurancePolicy) return state;
          const newClaims = state.insurancePolicy.claimsRemaining - 1;
          if (newClaims <= 0) {
            return { insurancePolicy: null };
          }
          return {
            insurancePolicy: {
              ...state.insurancePolicy,
              claimsRemaining: newClaims,
            },
          };
        }),

      clearInsurance: () => set({ insurancePolicy: null }),

      enterHeistMode: () =>
        set({
          heistModeActive: true,
          heistModeExpiresAt: Date.now() + ECONOMY.heistDuration * 1000,
          lastActiveAt: Date.now(),
        }),

      exitHeistMode: () =>
        set({
          heistModeActive: false,
          heistModeExpiresAt: null,
        }),

      recordSuccessfulDefense: () =>
        set((state) => ({
          successfulDefenses: state.successfulDefenses + 1,
        })),

      recordSuccessfulHeist: () =>
        set((state) => ({
          successfulHeists: state.successfulHeists + 1,
        })),

      recordCompletedHeist: () =>
        set((state) => ({
          completedHeists: state.completedHeists + 1,
        })),

      setProgressionFromServer: (completedHeists, successfulHeists) =>
        set((state) => {
          // Server truth can only raise progression, never regress it —
          // grandfathering for accounts with recorded heists. Tier jumps
          // from hydration are marked pre-announced in the same update
          // so returning players never see catch-up unlock fanfare.
          const merged = {
            completedHeists: Math.max(state.completedHeists, completedHeists),
            successfulHeists: Math.max(state.successfulHeists, successfulHeists),
          };
          return {
            ...merged,
            lastAnnouncedTier: Math.max(state.lastAnnouncedTier, getUnlockTier(merged)),
          };
        }),

      markTierAnnounced: (tier) =>
        set((state) => ({
          lastAnnouncedTier: Math.max(state.lastAnnouncedTier, tier),
        })),

      completeOnboarding: () => set({ onboardingCompleted: true }),

      updateRiskRating: (delta) =>
        set((state) => ({
          riskRating: Math.max(100, Math.min(2000, state.riskRating + delta)),
        })),

      resetPlayer: () => set({ ...initialState, id: `player-${Date.now()}` }),
    }),
    {
      name: 'safe-player-storage',
      // v1: tactile-redesign roster retirement. Any persisted loadout
      // holding a retired built-in is transparently substituted with its
      // kept analog so the safe stays playable (and its verifiable-lock
      // count is unchanged — retired types are all class-2).
      version: 2,
      migrate: (persisted) => {
        let state = persisted as PlayerState;
        if (state && (state.valuables === undefined || state.valuables === null)) {
          state = { ...state, valuables: state.safeBalance ?? ECONOMY.startingValuables };
        }
        // Progressive-disclosure grandfathering: any pre-ladder profile
        // with evidence of play keeps full access — never regress an
        // existing player to tier 0. (Server hydration re-asserts the
        // real counts for signed-in users.)
        const playedBefore =
          (state?.successfulHeists ?? 0) > 0 ||
          (state?.totalEarnings ?? 0) > 0 ||
          (state?.totalLosses ?? 0) > 0;
        if (state && state.completedHeists === undefined) {
          state = {
            ...state,
            completedHeists: playedBefore ? 5 : 0,
            lastAnnouncedTier: playedBefore ? 3 : 0,
          };
        }
        if (state?.securityLoadout?.modules) {
          const retired = migrateRetiredLoadout(state.securityLoadout);
          const raidReady = migratePracticeOnlyLoadout(retired.loadout);
          if (retired.changed || raidReady.changed) {
            return {
              ...state,
              securityLoadout: {
                modules: raidReady.loadout.modules,
                effectiveScore: calculateSecurityScore({ modules: raidReady.loadout.modules, effectiveScore: 0 }),
              },
            };
          }
        }
        return state;
      },
    }
  )
);
