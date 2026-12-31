// Credits a player earns by playing (#1716): the rebirth bonus, the extra
// credits of a new player's welcome boost and of a worn pet (#1608). Only the
// kernel asks this, for the reasons below. Never for trades, sales, gifts, the
// Bank, the arcade, gems turned into credits or the starting credits
// themselves. Legend loot is raised before it is granted
// (../../legends/loot-welcome.ts).
import { rebirthCents } from "@hype/contracts/rebirth-perks";

import { activeWelcomeBoost } from "../../welcome-boost/active";
import { petTenths } from "../economy/pet-perks";
import type { EventCtx } from "./registry";
import type { ObjectId } from "./types";

/** Kernel reasons that pay credits for playing on the game servers. */
const PLAY_REASONS: ReadonlySet<string> = new Set([
	"challenges.completed",
	"challenges.quick.win",
	"challenges.setCompleted",
	"contracts.turnIn",
	"levelUp",
	"quests.completed",
]);

/**
 * A level reached by an arcade play, Daily Games, Fort Fortune or the farm is
 * not earned on a server. Levels paid by ../../core/grant-xp.ts come in as
 * `site.<reason of the XP>`.
 */
const ARCADE_EVENT = /^(?:site\.(?:arcade|daily-games|farm|fortune)|farm)\./u;

const paidForPlay = (ctx: Pick<EventCtx, "type">, reason: string): boolean =>
	PLAY_REASONS.has(reason) && !ARCADE_EVENT.test(ctx.type);

/** Extra credits in percent for this grant, 0 without a boost. */
export async function welcomeCreditPct(
	ctx: Pick<EventCtx, "occurredAt" | "session" | "type">,
	userId: ObjectId,
	reason: string
): Promise<number> {
	if (!paidForPlay(ctx, reason)) {
		return 0;
	}
	const boost = await activeWelcomeBoost(userId, ctx.occurredAt, ctx.session);
	return boost?.creditPct ?? 0;
}

/** What the worn pet adds to this grant, in tenths of a percent (0 while AFK). */
export async function petCreditTenths(
	ctx: EventCtx,
	userId: ObjectId,
	reason: string
): Promise<number> {
	return paidForPlay(ctx, reason) ? await petTenths(ctx, userId, "credits") : 0;
}

/** `cents` as `user` gets them: every bonus is of the base, not of another one. */
export const playCents = (
	cents: number,
	user: { petTenths?: number; rebirths: number; welcomePct: number },
	reason: string
): number =>
	rebirthCents(cents, user.rebirths, reason) +
	Math.floor((cents * user.welcomePct) / 100) +
	Math.floor((cents * (user.petTenths ?? 0)) / 1000);
