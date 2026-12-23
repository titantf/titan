// The in-game casino gate (game-contract domains/casino-arcade.ts; CEO,
// 12 Dec 2026): the website's casino rule (lib/age-gate.ts `arcadeGate`) for
// the game servers. The private `arcade` section is
// `{ adult, answer, enabled }`:
// - `enabled`: always true on a server that runs the casino; kept for plugins
//   built before #1377 (the `arcade` kill switch is gone), remove later;
// - `adult`: the linked account's stored answer is 18 or older. Accounts a
//   game server created have no answer, so they are refused until the player
//   confirms in game or on titan.tf;
// - `answer`: the stored 18+ answer. Only a player with `none` gets the
//   in-game question (#1447), which sends `casino.age.answer`
//   (`applyAgeAnswer`): stored on the user of the Steam account that is
//   playing, with the website's rules (contracts/age.ts).
// The section's rev rises for the player when the answer changes (rev watch
// on `user.ageBracket`), so connected servers refetch within a long-poll
// instead of the 10 min revalidation.
// A server without the `casino` capability (community, or a public dev row
// that runs as community) can run no casino event, so it gets the fixed body
// `ARCADE_OFF_SERVER` (`enabled` false): the plugin hides the casino there and
// asks nothing. Before (13 Dec 2026) such a server got no section at all and
// the plugin, failing closed, told every player, adults included, to confirm
// they are 18+. The body says nothing about the player.
import {
	isAdult,
	isMinor,
	nextInGameAgeBracket,
	storedAgeBracket,
} from "@hype/contracts/age";
import { UserModel } from "@hype/db";
import {
	type AgeAnswerPayload,
	type AgeAnswerResult,
	type ArcadeSection,
	ArcadeSectionSchema,
} from "@hype/game-contract";

import { ageAnswerFields } from "../../../lib/age-answer";
import {
	type EventCtx,
	registerRevWatch,
	registerSnapshotSection,
} from "../core/registry";
import { hasCapability } from "../core/trust";
import type { GameServerCtx, ObjectId } from "../core/types";
import { actor } from "./common";

const str = (v: unknown): string | undefined =>
	v === null || v === undefined ? undefined : String(v);

/** What a server without the `casino` capability gets: the casino is hidden there. */
export const ARCADE_OFF_SERVER: ArcadeSection = Object.freeze({
	adult: false,
	answer: "none",
	enabled: false,
});

/** The fixed `arcade` body for `server`, or undefined when it loads per player. */
export const arcadeFixedFor = (
	server: GameServerCtx
): ArcadeSection | undefined =>
	hasCapability(server, "casino") ? undefined : ARCADE_OFF_SERVER;

function answerOf(bracket: unknown): ArcadeSection["answer"] {
	if (isAdult(bracket)) {
		return "18plus";
	}
	return isMinor(bracket) ? "under18" : "none";
}

/** The `arcade` section of a player (no linked user: not an adult). */
export async function arcadeSection(
	userId: ObjectId | null
): Promise<ArcadeSection> {
	const user = userId
		? await UserModel.findById(userId)
				.select({ ageBracket: 1 })
				.lean<{ ageBracket?: unknown }>()
		: null;
	const bracket = user?.ageBracket ?? null;
	// `enabled`: always true; kept for plugins built before #1377, remove later.
	return { adult: isAdult(bracket), answer: answerOf(bracket), enabled: true };
}

/** `casino.age.answer`: the in-game 18+ question, answered once and final. */
export async function applyAgeAnswer(
	ctx: EventCtx,
	{ answer }: AgeAnswerPayload
): Promise<AgeAnswerResult> {
	const me = actor(ctx);
	const row = await UserModel.findById(me.userId)
		.select({ ageBracket: 1 })
		.session(ctx.session)
		.lean<{ ageBracket?: unknown }>();
	if (!row) {
		return ctx.reject("PROFILE_NOT_FOUND", "No titan.tf account");
	}
	const current = storedAgeBracket(row.ageBracket);
	const next = nextInGameAgeBracket(current, answer);
	if (!next) {
		return ctx.reject("AGE_ANSWER_FINAL", "The age answer is already saved");
	}
	if (next !== current) {
		// Only from the answer read above, like POST /api/core/age. `null` also
		// matches a row without the field.
		const { matchedCount } = await UserModel.updateOne(
			{ _id: me.userId, ageBracket: current },
			{ $set: ageAnswerFields(next, ctx.occurredAt) },
			{ session: ctx.session }
		);
		if (matchedCount === 0) {
			return ctx.reject("AGE_ANSWER_FINAL", "The age answer changed meanwhile");
		}
	}
	ctx.touch(me.steamId, "arcade");
	ctx.audit({ answer, bracket: next });
	return { adult: isAdult(next) };
}

/** Register the section and the answer's rev watch. */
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
}
