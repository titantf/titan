// Game domain: casino — owned by the casino domain (docs/game/ARCHITECTURE.md §15.2).
//
// Registers (called once by ../index.ts, after the foundation):
// - events `casino.jackpot.deposit|draw`, `casino.duel.create|accept|cancel`,
//   `casino.towers.start|step|cashout`, `casino.bounty.place|claim`,
//   `minigames.target.win` and the server-scoped `casino.mapEnd` (all class
//   casino; official servers only by default);
// - the private snapshot section `bounty` ({ openCents, count });
// - the in-game casino gate (./arcade.ts): the private `arcade` section
//   ({ adult, enabled }), its rev watch on the 18+ answer and the fan-out
//   when the `arcade` flag is switched;
// - a step chained after the foundation's `session.end`: the leaver's tower
//   stake is refunded and their open duels are cancelled.
// Read endpoints live in routes/game/domains/casino.ts; the crash-fallback job
// `game-casino-expire` in ./jobs.ts.
import {
	BountySectionSchema,
	casinoBountyClaim,
	casinoBountyPlace,
	casinoDuelAccept,
	casinoDuelCancel,
	casinoDuelCreate,
	casinoJackpotDeposit,
	casinoJackpotDraw,
	casinoMapEnd,
	casinoTowersCashout,
	casinoTowersStart,
	casinoTowersStep,
	minigamesTargetWin,
} from "@hype/game-contract";

import { registerEvent, registerSnapshotSection } from "../core/registry";
import { registerArcadeGate } from "./arcade";
import { applyBountyClaim, applyBountyPlace, openBounty } from "./bounty";
import { applyDuelAccept, applyDuelCancel, applyDuelCreate } from "./duels";
import { applyJackpotDeposit, applyJackpotDraw } from "./jackpot";
import { applyMapEnd, chainSessionEndRefunds } from "./lifecycle";
import { applyTargetWin } from "./target";
import {
	applyTowersCashout,
	applyTowersStart,
	applyTowersStep,
} from "./towers";

let registered = false;

/** Register the casino domain's handlers. */
export function register(): void {
	if (registered) {
		return;
	}
	registered = true;

	registerEvent(casinoJackpotDeposit, (ctx, p) => applyJackpotDeposit(ctx, p));
	registerEvent(casinoJackpotDraw, (ctx, p) => applyJackpotDraw(ctx, p));
	registerEvent(casinoDuelCreate, (ctx, p) => applyDuelCreate(ctx, p));
	registerEvent(casinoDuelAccept, (ctx, p) => applyDuelAccept(ctx, p));
	registerEvent(casinoDuelCancel, (ctx, p) => applyDuelCancel(ctx, p));
	registerEvent(casinoTowersStart, (ctx, p) => applyTowersStart(ctx, p));
	registerEvent(casinoTowersStep, (ctx, p) => applyTowersStep(ctx, p));
	registerEvent(casinoTowersCashout, (ctx, p) => applyTowersCashout(ctx, p));
	registerEvent(casinoBountyPlace, (ctx, p) => applyBountyPlace(ctx, p));
	registerEvent(casinoBountyClaim, (ctx, p) => applyBountyClaim(ctx, p));
	registerEvent(minigamesTargetWin, (ctx, p) => applyTargetWin(ctx, p));
	registerEvent(casinoMapEnd, (ctx, p) => applyMapEnd(ctx, p));

	chainSessionEndRefunds();

	registerSnapshotSection("bounty", {
		load: ({ steamId }) => openBounty(steamId),
		schema: BountySectionSchema,
	});
	registerArcadeGate();
}
