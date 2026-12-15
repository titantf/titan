// The in-game casino gate (game-contract domains/casino-arcade.ts; CEO,
// 12 Dec 2026): the website's casino rule (lib/age-gate.ts `arcadeGate`) for
// the game servers. The private `arcade` section is `{ adult, enabled }`:
// - `enabled`: the `arcade` feature flag, read past the flags cache so a
//   refetch right after a switch never carries the old value;
// - `adult`: the linked account's stored answer is 18 or older. Accounts a
//   game server created have no answer, so they are refused until the player
//   confirms on titan.tf.
// The section's rev rises for the player when the answer changes (rev watch
// on `user.ageBracket`) and for every player in game when an admin switches
// the flag (`onFlagSwitch`), so connected servers refetch within a long-poll
// instead of the 10 min revalidation.
// A server without the `casino` capability (community, or a public dev row
// that runs as community) can run no casino event, so it gets the fixed body
// `ARCADE_OFF_SERVER` ({ adult: false, enabled: false }): the plugin hides the
// casino there. Before (13 Dec 2026) such a server got no section at all and
// the plugin, failing closed, told every player, adults included, to confirm
// they are 18+. The body says nothing about the player.
import { isAdult } from "@hype/contracts/age";
import { GamePresenceModel, UserModel } from "@hype/db";
import { type ArcadeSection, ArcadeSectionSchema } from "@hype/game-contract";

import { isFlagEnabledFresh, onFlagSwitch } from "../../core/flags";
import { logGameError } from "../core/log";
import { registerRevWatch, registerSnapshotSection } from "../core/registry";
import { bulkBumpRevs, revFromDate } from "../core/revs";
import { hasCapability } from "../core/trust";
import type { GameServerCtx, ObjectId } from "../core/types";

const str = (v: unknown): string | undefined =>
	v === null || v === undefined ? undefined : String(v);

/** What a server without the `casino` capability gets: the casino is hidden there. */
export const ARCADE_OFF_SERVER: ArcadeSection = Object.freeze({
	adult: false,
	enabled: false,
});

/** The fixed `arcade` body for `server`, or undefined when it loads per player. */
export const arcadeFixedFor = (
	server: GameServerCtx
): ArcadeSection | undefined =>
	hasCapability(server, "casino") ? undefined : ARCADE_OFF_SERVER;

/** The `arcade` section of a player (no linked user: not an adult). */
export async function arcadeSection(
	userId: ObjectId | null
): Promise<ArcadeSection> {
	const [enabled, user] = await Promise.all([
		isFlagEnabledFresh("arcade"),
		userId
			? UserModel.findById(userId)
					.select({ ageBracket: 1 })
					.lean<{ ageBracket?: unknown }>()
			: Promise.resolve(null),
	]);
	return { adult: isAdult(user?.ageBracket ?? null), enabled };
}

/**
 * Bump the `arcade` rev of every player with an open game session. The rev is
 * the next second's, above any rev a change earlier in this second wrote, so
 * every connected server refetches the section. Returns how many were bumped.
 */
export async function bumpArcadeInGame(now = new Date()): Promise<number> {
	const live: string[] = await GamePresenceModel.distinct("steamId", {
		endedAt: null,
	});
	const rev = revFromDate(new Date(now.getTime() + 1000));
	const bumps = new Map(
		live.map((steamId) => [steamId, new Map([["arcade", rev]])] as const)
	);
	await bulkBumpRevs(bumps);
	return bumps.size;
}

/** Register the section, the answer's rev watch and the flag fan-out. */
export function registerArcadeGate(): void {
	registerSnapshotSection("arcade", {
		fixedFor: arcadeFixedFor,
		load: ({ userId }) => arcadeSection(userId),
		schema: ArcadeSectionSchema,
	});
	registerRevWatch({
		collection: "user",
		fields: ["ageBracket"],
		keyOf: (doc) => ({ steamId: str(doc.steamId), userId: str(doc._id) }),
		sections: ["arcade"],
	});
	onFlagSwitch(async (key) => {
		if (key !== "arcade") {
			return;
		}
		try {
			await bumpArcadeInGame();
		} catch (error) {
			// The 10 min snapshot revalidation still catches up.
			logGameError("[game] arcade flag rev fan-out failed", error);
		}
	});
}
