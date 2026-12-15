// Player email: delivery settings (/api/core/settings/email) and the public
// unsubscribe link (/api/core/email/unsubscribe, csrf-exempt, token only).
import { Hono } from "hono";
import { z } from "zod";

import { ENV } from "../../env.server";
import {
	type AppEnv,
	currentUser,
	HttpError,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import {
	confirmVerificationCode,
	emailStatus,
	sendVerificationCode,
	updateEmailCategories,
} from "../../services/email/address";
import { readUnsubscribeToken } from "../../services/email/tokens";

const categoriesSchema = z.object({
	account: z.boolean(),
	news: z.boolean(),
	recap: z.boolean(),
});

const statusSchema = z.object({
	address: z.string(),
	categories: categoriesSchema,
	codePending: z.boolean(),
	sendingEnabled: z.boolean(),
	verified: z.boolean(),
});

const codeBody = z.object({ code: z.string().regex(/^\d{6}$/, "6 digits") });
const unsubscribeQuery = z.object({ t: z.string().min(1).max(200) });
const unsubscribeResponse = z.object({
	category: z.enum(["account", "recap", "news"]),
	unsubscribed: z.boolean(),
});

export const emailSettingsRoutes = new Hono<AppEnv>()
	/** GET /api/core/settings/email → delivery state of the contact email. */
	.get(
		"/",
		describe({ response: statusSchema, summary: "Email delivery settings" }),
		requireUser,
		async (c) => c.json(await emailStatus(currentUser(c).id))
	)
	/** POST /api/core/settings/email/verify/send → email a 6-digit code. */
	.post(
		"/verify/send",
		describe({ response: statusSchema, summary: "Send an email code" }),
		requireUser,
		rateLimit({ key: "core.email.code", max: 5, windowMs: 60 * 60_000 }),
		async (c) => {
			const userId = currentUser(c).id;
			await sendVerificationCode(userId);
			return c.json(await emailStatus(userId));
		}
	)
	/** POST /api/core/settings/email/verify { code } → confirm the address. */
	.post(
		"/verify",
		describe({ response: statusSchema, summary: "Confirm the email code" }),
		requireUser,
		rateLimit({ key: "core.email.verify", max: 20, windowMs: 60 * 60_000 }),
		validate("json", codeBody),
		async (c) => {
			const userId = currentUser(c).id;
			await confirmVerificationCode(userId, c.req.valid("json").code);
			return c.json(await emailStatus(userId));
		}
	)
	/** PATCH /api/core/settings/email/categories { account?, recap?, news? }. */
	.patch(
		"/categories",
		describe({ response: statusSchema, summary: "Email categories" }),
		requireUser,
		rateLimit({ key: "core.email.prefs", max: 60, windowMs: 60 * 60_000 }),
		validate("json", categoriesSchema.partial()),
		async (c) => {
			const userId = currentUser(c).id;
			await updateEmailCategories(userId, c.req.valid("json"));
			return c.json(await emailStatus(userId));
		}
	);

function readToken(t: string) {
	const parsed = readUnsubscribeToken(ENV.BETTER_AUTH_SECRET, t);
	if (!parsed) {
		throw new HttpError(400, "BAD_LINK", "This unsubscribe link is not valid");
	}
	return parsed;
}

export const emailUnsubscribeRoutes = new Hono<AppEnv>()
	/** GET /api/core/email/unsubscribe?t= → which category the link is for. */
	.get(
		"/unsubscribe",
		describe({
			response: unsubscribeResponse,
			summary: "Read an unsubscribe link",
		}),
		rateLimit({ by: "ip", key: "core.email.unsub", max: 60, windowMs: 60_000 }),
		validate("query", unsubscribeQuery),
		(c) => {
			const { category } = readToken(c.req.valid("query").t);
			return c.json({ category, unsubscribed: false });
		}
	)
	/**
	 * POST /api/core/email/unsubscribe?t= → turn that category off. The page's
	 * confirm button and RFC 8058 one-click posts from mail providers.
	 */
	.post(
		"/unsubscribe",
		describe({ response: unsubscribeResponse, summary: "Unsubscribe" }),
		rateLimit({ by: "ip", key: "core.email.unsub", max: 60, windowMs: 60_000 }),
		validate("query", unsubscribeQuery),
		async (c) => {
			const { category, userId } = readToken(c.req.valid("query").t);
			await updateEmailCategories(userId, { [category]: false });
			return c.json({ category, unsubscribed: true });
		}
	);
