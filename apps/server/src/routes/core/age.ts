// POST /api/core/age: the player's answer to the 16+ confirmation (shown
// before anything else on their first web visit) or to the 18+ gate (shown
// before the casino, crates, the arcade and card checkouts). The answer is
// stored on the user row with its time (contracts/age.ts). "Under 16" signs
// the player out everywhere and flags the account for staff
// (`ageRestrictedAt`); nothing is deleted. A limited in-game session (scope
// `game-motd`, #481) may only confirm 16+. Every other answer needs the full
// Steam sign-in: "under 16" is final and ends every session, "under 18" is
// final too, and "18 or older" is an adult declaration. The game servers ask
// the 18+ question themselves for the Steam account that is playing
// (services/game/casino/arcade.ts, #1447).
import {
	AGE_ANSWERS,
	AGE_NEEDS_FULL_SIGN_IN_CODE,
	type AgeStatus,
	isAgeBracket,
	nextAgeBracket,
	storedAgeBracket,
} from "@hype/contracts/age";
import { SessionModel, UserModel } from "@hype/db";
import { Hono } from "hono";
import { z } from "zod";

import { ageAnswerFields } from "../../lib/age-answer";
import {
	type AppEnv,
	currentUser,
	HttpError,
	MOTD_SCOPE,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { ageStatusSchema } from "./schemas";

export const ageAnswerSchema = z.object({ answer: z.enum(AGE_ANSWERS) });

interface AgeFields {
	adultConfirmedAt?: Date | string | null;
	ageBracket?: unknown;
	ageConfirmedAt?: Date | string | null;
}

const iso = (value: Date | string | null | undefined): string | null =>
	value ? new Date(value).toISOString() : null;

/** The `age` of the `/me` DTO from a user row or session user. */
export const ageStatusOf = (user: AgeFields | null | undefined): AgeStatus => ({
	adultConfirmedAt: iso(user?.adultConfirmedAt),
	bracket: isAgeBracket(user?.ageBracket) ? user.ageBracket : null,
	confirmedAt: iso(user?.ageConfirmedAt),
});

const ageLimit = rateLimit({ key: "core.age", max: 20, windowMs: 60_000 });

export const ageRoutes = new Hono<AppEnv>().post(
	"/",
	describe({
		errors: [
			{
				code: "AGE_ANSWER_FINAL",
				description: "The answer conflicts with one already given",
				status: 409,
			},
			{
				code: AGE_NEEDS_FULL_SIGN_IN_CODE,
				description:
					"Any answer but 16 or older from an in-game session: sign in with Steam on the website to answer",
				status: 403,
			},
		],
		response: z.object({ age: ageStatusSchema, signedOut: z.boolean() }),
		summary: "Answer the 16+ confirmation or the 18+ gate",
	}),
	requireUser,
	ageLimit,
	validate("json", ageAnswerSchema),
	async (c) => {
		const user = currentUser(c);
		const { answer } = c.req.valid("json");
		const session = c.get("session") as { scope?: string | null } | null;
		if (answer !== "16plus" && session?.scope === MOTD_SCOPE) {
			throw new HttpError(
				403,
				AGE_NEEDS_FULL_SIGN_IN_CODE,
				"Sign in with Steam on the website to give that answer."
			);
		}
		const row = await UserModel.findById(user.id, {
			adultConfirmedAt: 1,
			ageBracket: 1,
			ageConfirmedAt: 1,
		}).lean<AgeFields>();
		const current = storedAgeBracket(row?.ageBracket);
		const next = nextAgeBracket(current, answer);
		if (!next) {
			throw new HttpError(
				409,
				"AGE_ANSWER_FINAL",
				"Your age answer is already saved. Contact support to change it."
			);
		}
		if (next === current) {
			return c.json({ age: ageStatusOf(row), signedOut: false });
		}
		const now = new Date();
		const fields = ageAnswerFields(next, now);
		// Only from the bracket read above: two answers sent at once cannot
		// both land (the loser re-reads and gets the rules again).
		const updated = await UserModel.findOneAndUpdate(
			// `ageBracket: null` also matches a row without the field.
			{ _id: user.id, ageBracket: current },
			{ $set: fields },
			{
				returnDocument: "after",
				projection: { adultConfirmedAt: 1, ageBracket: 1, ageConfirmedAt: 1 },
			}
		).lean<AgeFields>();
		if (!updated) {
			throw new HttpError(
				409,
				"AGE_ANSWER_FINAL",
				"Your age answer changed meanwhile. Reload and try again."
			);
		}
		c.get("log")?.set({ age: { answer, bracket: next } });
		if (next === "under16") {
			await SessionModel.deleteMany({ userId: user.id });
			return c.json({ age: ageStatusOf(updated), signedOut: true });
		}
		return c.json({ age: ageStatusOf(updated), signedOut: false });
	}
);
