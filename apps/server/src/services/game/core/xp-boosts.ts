// The boosts of the reward kernel (./rewards.ts): who raises XP, and what a run
// of XP is worth with all of them, before the rebirth boost.
import { GameRejection } from "./errors";
import type { EventCtx } from "./registry";
import type { ObjectId } from "./types";
import type { XpReward } from "./xp-runs";

export interface XpBoostInput {
	baseMilliXp: number;
	ctx: EventCtx;
	reason: string;
	userId: ObjectId;
}

/** Returns a multiplier (1 = none). Implemented by economy (raid, event, twilight, Friday, sponsor, Plus…). */
export type XpBoostProvider = (input: XpBoostInput) => Promise<number> | number;

const boostProviders: {
	provider: XpBoostProvider;
	unboosted?: ReadonlySet<string>;
}[] = [];

/**
 * `unboosted`: the reasons this provider never raises. A provider that names
 * them answers the same for all other reasons, so one grant asks it once.
 * Returns what takes the provider away again, for a test that adds its own.
 */
export function registerXpBoostProvider(
	provider: XpBoostProvider,
	unboosted?: ReadonlySet<string>
): () => void {
	const added = { provider, unboosted };
	boostProviders.push(added);
	return () => {
		const at = boostProviders.indexOf(added);
		if (at !== -1) {
			boostProviders.splice(at, 1);
		}
	};
}

let suspended = false;
/** Through `suspendRewardPluginsForTests`, which refuses in production. */
export function suspendXpBoostsForTests(value: boolean): void {
	suspended = value;
}

/** The XP of a grant with every registered boost, before the rebirth boost. */
async function boostedMilliXp(
	ctx: EventCtx,
	userId: ObjectId,
	reward: XpReward,
	known: Map<XpBoostProvider, number>
): Promise<number> {
	let multiplier = 1;
	for (const { provider, unboosted } of suspended ? [] : boostProviders) {
		if (unboosted?.has(reward.reason)) {
			continue;
		}
		const m =
			known.get(provider) ??
			// biome-ignore lint/performance/noAwaitInLoops: providers compose in order
			(await provider({
				baseMilliXp: reward.baseMilliXp,
				ctx,
				reason: reward.reason,
				userId,
			}));
		if (unboosted) {
			known.set(provider, m);
		}
		if (Number.isFinite(m) && m > 0) {
			multiplier *= m;
		}
	}
	return Math.floor(reward.baseMilliXp * multiplier);
}

/** The boosted XP of a run. Each boost that can be is looked up once. */
export async function runMilliXp(
	ctx: EventCtx,
	userId: ObjectId,
	parts: readonly XpReward[]
): Promise<number> {
	const known = new Map<XpBoostProvider, number>();
	let milliXp = 0;
	for (const part of parts) {
		if (!(Number.isSafeInteger(part.baseMilliXp) && part.baseMilliXp >= 0)) {
			throw new GameRejection("INVALID_REWARD", "baseMilliXp must be >= 0");
		}
		milliXp += part.exact
			? part.baseMilliXp
			: // biome-ignore lint/performance/noAwaitInLoops: one read at a time in a transaction
				await boostedMilliXp(ctx, userId, part, known);
	}
	return milliXp;
}
