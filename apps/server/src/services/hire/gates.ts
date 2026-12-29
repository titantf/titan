// Who may hire and who may stand as a target (#1758): the level and account
// age rules of Workshop contracts, no banned players and none with a trade ban,
// nobody who blocked the other, and no deal between two accounts of the same
// person.
import type { HireKind } from "@hype/contracts/hire-rules";
import { PLAYER_CONTRACT_LIMITS as L } from "@hype/contracts/player-contracts";
import type { mongoose } from "@hype/db";

import { sharesAddress } from "../core/shared-address";
import { standingOf } from "../player-contracts/gates";
import { eitherBlocked } from "../social/block-checks";
import { hireError } from "./errors";

type Id = mongoose.Types.ObjectId | string;

const RULES = {
	hirer: {
		days: L.authorMinAccountDays,
		level: L.authorMinLevel,
		verb: "hire a target",
	},
	target: {
		days: L.completerMinAccountDays,
		level: L.completerMinLevel,
		verb: "stand as a target",
	},
} as const satisfies Record<HireKind, unknown>;

/** Why this player may not be the hirer or the target (empty: they may). */
export async function hireReasons(
	userId: Id,
	now: Date,
	session?: mongoose.ClientSession
): Promise<Record<HireKind, string[]>> {
	const standing = await standingOf(userId, now, session);
	const reasonsFor = (kind: HireKind): string[] => {
		const { days, level, verb } = RULES[kind];
		if (!standing) {
			return ["This account has no player profile yet."];
		}
		return [
			...(standing.banned ? [`Banned players cannot ${verb}.`] : []),
			...(standing.tradeBanned
				? [`Players with a trade ban cannot ${verb}.`]
				: []),
			...(standing.level < level
				? [
						`You need level ${level} to ${verb}. You are level ${standing.level}.`,
					]
				: []),
			...(standing.accountDays < days
				? [`Your account must be ${days} days old to ${verb}.`]
				: []),
		];
	};
	return { hirer: reasonsFor("hirer"), target: reasonsFor("target") };
}

/** 403 when this player may not take that side. */
export async function assertMayHire(
	userId: Id,
	kind: HireKind,
	now: Date,
	opts: { self: boolean; session?: mongoose.ClientSession }
): Promise<void> {
	const [reason] = (await hireReasons(userId, now, opts.session))[kind];
	if (reason) {
		throw hireError(
			"notAllowed",
			opts.self ? reason : "The other player cannot do this right now."
		);
	}
}

/**
 * The two may deal with each other. `sameAddress` is what the game server
 * sees: both play from one internet connection.
 */
export async function assertMayDeal(
	a: Id,
	b: Id,
	now: Date,
	sameAddress = false
): Promise<void> {
	if (String(a) === String(b)) {
		throw hireError("notAllowed", "This is your own offer.");
	}
	if (await eitherBlocked(a, b)) {
		throw hireError("notAllowed", "You two cannot hire each other.");
	}
	if (sameAddress || (await sharesAddress(a, [b], now))) {
		throw hireError(
			"notAllowed",
			"You two cannot hire each other. Deals between accounts of one person are not allowed."
		);
	}
}
