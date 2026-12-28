# SAFE playtest review

This is a plain-language review of the current SAFE build, written for the owner before a closed playtest. I checked the code, ran the tests, built the app, opened the live sites, and fixed a handful of clear problems on a separate branch. I did not change live servers, live player data, or hosting settings.

**Short answer:** the game is a real multiplayer app now, not a mock-up. The current code builds, and **594 automated tests passed**. A closed playtest can happen, but only after a live two-account check, and only if testers use the Vercel site rather than GitHub Pages. The biggest remaining risks are database permission holes that could let a determined player change their own token balance, plus several lock games the server still cannot fully prove were beaten.

---

## What I verified myself

The earlier notes were mostly right. Here is what I confirmed:

| Claim | What I found |
|---|---|
| React 19, Vite, Tailwind, Supabase | Yes. Auth, database, and server functions are all in this repo. |
| Production is https://safe-orpin-xi.vercel.app | Yes. The live site shows the current tutorial and magic-link sign-in. |
| GitHub Pages is an old January build | Yes. The `gh-pages` branch was last updated 22 January 2026 and still shows the old “Welcome to SAFE” screen. |
| Last reported suite was 586 tests | Yes, on `main` before these fixes: **586 passed**. After the fixes on this branch: **594 passed**. |
| 37 mini-games, 11 retired, 9 Featured | Yes. |
| Server decides attacks; 10-minute exposure; insurance; marketplace; AI builder | The attack, exposure, marketplace, and AI builder paths exist. Insurance is only half-connected (see finding 4). |
| Two-player defence untested live | Still true. The last defence write-up says the same. |
| Most arcade/puzzle locks only plausibility-checked | Still true, with a safety net described below. |
| Leaderboard showed fake names | Was true. This branch now loads real vault balances. |
| History could miss server attacks | Partially true. Fights were written to the phone’s local storage during play, but a refresh, a second device, or a missed defence poll could lose them. This branch reloads History from the server. |
| Anti-bot design is not built | True. `ANTI-AUTOMATION.md` is still a design note. |
| Nothing tested on real phones | I tested a 390×844 phone-sized browser, not a physical iPhone or Android. |
| `CLAUDE.md` said there was no backend | Was true. That file is updated on this branch. |

Build: `npm run build` succeeded. Lint: 0 errors (warnings only).

---

## What already works

- A new player sees a short tutorial, then signs in with an email magic link.
- After sign-in, the vault, heist briefing, lock builder, marketplace, and AI game builder are real screens, not placeholders.
- Starting a raid asks the server for the three locks. Finishing a raid sends the results back to the server, which decides win or lose and moves tokens.
- A vault can only be listed and attacked while its owner is in the 10-minute exposure window.
- Defence reporting now reads real attack records. It no longer invents raids or mints tokens.
- Some locks are fully checked on the server: Keypad, Color Code, Combination, Chess Puzzle, and player-made DSL games.
- If a vault has none of those checkable locks, the server refuses to award a breach. That stops the old “just tell the server I won” cheat from emptying a vault.
- The interface is built for a phone: large tap targets, bottom navigation, and safe-area padding.

![Live Vercel tutorial](docs/review/prod-onboarding.png)

![Live Vercel sign-in](docs/review/prod-signin.png)

![Old GitHub Pages build](docs/review/pages-old-build.png)

---

## How the game is put together

Think of three layers:

1. **The phone/browser app** draws the vault, locks, and menus. It can remember things on the device, but a signed-in player’s tokens and raid results are supposed to come from the server.
2. **Supabase** stores accounts, vaults, attacks, and the token ledger. Row-level security is the rulebook for who may read or write each table.
3. **Server functions** start raids, check answers, open and close the 10-minute window, settle tokens, and run the AI builder.

Practice bots still fill the target list when few real players are exposed. That is useful for a small playtest.

---

## Findings, most important first

### 1. Database permissions may still let a player rewrite their own vault — playtest risk

The rulebook in the repo lets a signed-in owner update their whole vault row. That row includes the token balance and the exposure timer. The same repo also contains a token-writing function, `insert_ledger`, marked to run with full database power. The browser code still tries to call that function during first-login migration.

If the live database matches these files, a technically skilled tester could give themselves tokens or stay hidden while raiding. I did **not** probe or change the live database, so this is a “must check on the live project” item, not a proven live exploit.

Also in the same family:

- A player can update their own profile row, including the matchmaking rating.
- A creator can update their own custom-game row, including the live/rejected status, instead of going only through the server builder.
- Public snapshot views can expose every vault’s loadout and balance to any signed-in user, including vaults that are not currently exposed.

**Ask before playtest:** have someone with Supabase access confirm, in the dashboard, that players cannot update `safes.balance` or call `insert_ledger` themselves.

### 2. Many locks are still only “does this look plausible?”

Arcade and most puzzle locks send a score and a time. The server checks that the score is between 0 and 1 and that the run was not impossibly fast. It does not replay the game. A bot that actually plays, or a cheat that waits a few seconds and reports a pass, can clear those locks.

The safety net is real: every defendable vault is supposed to include at least one lock the server can fully check. A forged arcade result alone should not empty a vault. It can still make the other two locks free.

This is acceptable for a closed friends playtest. It is not acceptable if tokens later have cash value.

### 3. Two live players have not been watched through a full raid and defence

Unit tests cover the rules. The last defence notes say nobody has watched:

- player A expose,
- player B start a raid,
- the “you are under attack” banner appear on A’s phone,
- A leave exposure while B is still playing,
- both Histories and both balances settle correctly.

That live rehearsal is the main thing standing between this build and a closed playtest.

### 4. Insurance on the Insurance screen does not reach the server

Buying insurance only changes the number on the device. The server looks for insurance records in the database when a vault is breached. Those records are never created by the current Insurance screen. Testers can think they are covered when they are not.

I did not change insurance rules or add a new paid service. This needs a small server purchase path later.

### 5. History used to live mainly on the device

During a session, finished raids were saved in the browser. Sign out, switch phones, or miss the defence poll, and History could go blank even though the server still had the fight. This branch reloads History from the server after sign-in.

### 6. The leaderboard used fake rival names

The old board invented names such as CryptoKing and random scores. This branch ranks real signed-in vaults by token balance. Heist-count and defence-rate tabs were removed because other players’ attack records are not public.

### 7. A new player’s main vault button pointed at a locked screen

The default vault scores as “Vulnerable”, so the big button said “Strengthen defenses” and opened Security. Security stays locked until the first heist. The locked screen did offer “Start a heist”, but the first tap was a dead end. This branch sends a brand-new player to heist mode instead.

### 8. On a phone-sized screen, “Expose for 10 minutes” sat under the bottom menu

The briefing is tall. The orange expose button landed under the fixed navigation. Extra space at the bottom of that screen now lets the button scroll fully into view. Testers still need to scroll a little on a short phone.

![Heist briefing after the spacing fix](docs/review/local-heist.png)

### 9. Exposure could drift between the phone and the server

The 10-minute window is stored on the server, but the phone kept its own copy. Refreshing, or letting the timer run out, did not always tell the server to close the window, and signing in did not always restore an open window. This branch reads the server timer on sign-in, and closing or expiring exposure now also closes the server window.

The vault screen’s “Exit exposure” button previously only changed the phone. It now also closes the server window.

### 10. GitHub Pages will confuse testers

https://00roderick00.github.io/SAFE/ is a January client-only build. Send playtesters to https://safe-orpin-xi.vercel.app only.

### 11. Anti-bot work is still a plan

`ANTI-AUTOMATION.md` is honest: nothing in that design is built. Fine for a closed playtest with people you know. Not fine for an open launch.

### 12. Secrets

I found **no service-role key and no Anthropic key** in the current files. The public repo is public, so that matters.

I **did** find the Supabase **publishable** browser key written into `PROGRESS-PHASE2.md`. That kind of key is meant to ship inside the website, and the live site already contains it. It is not the master database password. I did not rotate anything. I removed the literal key from that notes file and left a placeholder. If you want belt-and-braces hygiene, rotate the publishable key in Supabase yourself later; I was asked not to rotate secrets.

GitHub secret scanning is currently disabled on the repo.

### 13. Phone and performance notes

- I exercised the current build at iPhone size in a browser. I did not use a real phone, so touch feel, iOS Safari, and notches are still unchecked.
- Mini-games load one at a time, which keeps the first download smaller. The production bundle’s largest pieces are React and the Supabase client, which is normal.
- `npm audit` reports React Router advisories. Most of those apply to server-rendered Router setups. This app is a browser single-page app. Still worth updating Router when convenient.
- `ECONOMY.heistMinActivity` says a player must stay 60 seconds or finish one raid before leaving exposure. Nothing in the app enforces that.

### 14. Docs were stale

`CLAUDE.md` still described a client-only prototype with no tests. `README.md` and `DEPLOY.md` still talked about a nested `~/SAFE/SAFE` folder. Those files now describe this repo, Vercel production, and the leftover Pages build.

---

## What this branch changed

Safe, small fixes only. No economy rewrite, no hosting changes, no live data edits.

- Leaderboard reads real vault handles and balances.
- History reloads settled attacks and defences from the server after sign-in.
- Exposure state is restored from the server, and timer expiry / vault-screen exit now close the server window.
- New players are sent to their first heist instead of locked Security.
- The heist briefing can scroll the expose button above the bottom menu.
- `CLAUDE.md`, `README.md`, `DEPLOY.md`, and the repo-check script match the current project.
- The publishable key was removed from the Phase 2 notes.

![Local vault after the new-player button fix](docs/review/local-home.png)

![Leaderboard with real-data empty/self state](docs/review/local-leaderboard.png)

The leaderboard screenshot is from a local run with no live database attached, so it correctly shows only the current player and no invented rivals.

---

## What blocks a closed playtest

Must do before inviting people:

1. Confirm the live database does **not** let a player edit their own balance or call the token-writing function.
2. Run one live two-account raid: expose, attack, defence banner, History, balances.
3. Give testers the Vercel URL only.
4. Tell testers insurance is not reliable yet, or leave Insurance unused.

Should do soon after:

5. Try the same loop on a real iPhone and a real Android phone.
6. Watch History after a refresh and after signing in on a second device.
7. Decide whether Pages should be turned off or pointed at a “use Vercel” notice.

Not required for a friends playtest: full replay checks for every arcade game, the anti-bot system, or a public launch.

---

## Suggested next steps

1. Review this pull request. Do not merge until you are ready for Vercel to rebuild production from `main`.
2. Do the two-account live check on the current production site, then again on this branch if you deploy a preview.
3. Have the database permission check done in the Supabase dashboard.
4. Keep the playtest closed, with known players, until findings 1–3 are settled.
