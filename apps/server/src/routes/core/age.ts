// POST /api/core/age: the player's answer to the 16+ confirmation (shown
// before anything else on their first web visit) or to the 18+ gate (shown
// before the casino, crates, the arcade and card checkouts). The answer is
// stored on the user row with its time (contracts/age.ts). "Under 16" signs
// the player out everywhere and flags the account for staff
// (`ageRestrictedAt`); nothing is deleted.
import {
	AGE_ANSWERS,
	type AgeBracket,
	type AgeStatus,
	isAgeBracket,
	nextAgeBracket,
} from "@hype/contracts/age";
import { SessionModel, UserModel } from "@hype/db";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	HttpError,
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

/** What moving to `next` writes on the user row. */
function fieldsFor(next: AgeBracket, now: Date): Record<string, unknown> {
	switch (next) {
		case "under16":
			return { ageBracket: next, ageRestrictedAt: now };
		case "16plus":
		case "under18":
			return { ageBracket: next, ageConfirmedAt: now };
		default:
			return { adultConfirmedAt: now, ageBracket: next, ageConfirmedAt: now };
	}
}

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
		const row = await UserModel.findById(user.id, {
			adultConfirmedAt: 1,
			ageBracket: 1,
			ageConfirmedAt: 1,
		}).lean<AgeFields>();
		const current = isAgeBracket(row?.ageBracket) ? row.ageBracket : null;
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
		const fields = fieldsFor(next, now);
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
