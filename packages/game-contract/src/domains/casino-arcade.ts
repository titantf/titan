// Domain contract: the in-game casino gate — owned by the casino domain
// (ARCHITECTURE.md §15.2; CEO, 12 Dec 2026).
//
// The game servers apply the website's casino rule (apps/server/src/lib/
// age-gate.ts `arcadeGate`): only a linked account whose stored answer is 18
// or older may play, bet or open chests. The private `arcade` section carries
// that answer; include/titan/arcade.inc reads it, and a player without it (no
// linked account, no session yet, API down) is refused. Its rev rises when the
// player's answer changes (rev watch on `user.ageBracket`). The `arcade` kill
// switch is gone (#1377); `enabled` stays for plugins already on the servers.
// A player without an answer gets the question in game (#1447,
// include/titan/arcade_question.inc): `casino.age.answer` stores it for the
// Steam account that is playing, with the website's rules.
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import { defineEvent, defineSection } from "../registry";

export const AgeAnswerPayload = z.object({
	answer: z.enum(["18plus", "under18"]),
});
export type AgeAnswerPayload = z.infer<typeof AgeAnswerPayload>;

export const AgeAnswerResult = z.object({
	/** The stored answer is 18 or older. */
	adult: z.boolean(),
});
export type AgeAnswerResult = z.infer<typeof AgeAnswerResult>;

export const casinoAgeAnswer = defineEvent({
	class: "casino",
	description:
		"The player's answer to the in-game 18+ question, stored once on their own account like the website's. Both answers are final (staff can clear them): AGE_ANSWER_FINAL when it conflicts with the stored one; the same answer again changes nothing.",
	domain: "casino",
	emitters: [
		"titan-bounty",
		"titan-casino",
		"titan-farm",
		"titan-items",
		"titan-store",
	],
	immediate: true,
	limits: { perPlayerPerMinute: 10, perServerPerMinute: 120 },
	payload: AgeAnswerPayload,
	result: AgeAnswerResult,
	type: "casino.age.answer",
});

export const ArcadeSectionSchema = z.object({
	/** The linked account's stored age answer is 18 or older. */
	adult: z.boolean(),
	/** The stored 18+ answer: only `none` may be asked in game. */
	answer: z.enum(["none", "under18", "18plus"]),
	// Always true; kept for plugins built before #1377, remove later (false
	// only on a server without the casino). The JSDoc below feeds the
	// generated docs and changes with the next docs regeneration.
	/** The `arcade` feature flag: off, the casino commands and menu rows are gone. */
	enabled: z.boolean(),
});
export type ArcadeSection = z.infer<typeof ArcadeSectionSchema>;

export const arcadeSection = defineSection({
	description:
		"The in-game casino gate, the website's rule: `enabled` is the `arcade` feature flag (off hides every casino, coinflip, bounty, farm and chest command and menu row) and `adult` is whether the linked account confirmed 18 or older. `answer` is the stored 18+ answer; only a player with `none` is asked in game. Refetched for every player in game when the flag is switched and for the player when the answer changes.",
	domain: "casino",
	name: "arcade",
	schema: ArcadeSectionSchema,
	visibility: "private",
});
