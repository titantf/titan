// The code by email a first second step needs (#484), at
// /api/core/two-step/setup-email. Who needs it: services/two-step/setup-email.ts.
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, HttpError, rateLimit, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import { requireStaffAccount } from "../../lib/staff-gate";
import { logStaffAction } from "../../services/admin/logs";
import {
	passSetupEmail,
	sendSetupEmail,
	setupEmailOf,
} from "../../services/two-step/setup-email";
import { loadTwoStep } from "../../services/two-step/store";
import { requireNewSignIn, statusOf, whoOf } from "./two-step-changes";
import { twoStepStatusSchema, typedCode } from "./two-step-schemas";

const once = idempotent({ maxStoredBytes: 0 });

export const setupEmailRoutes = new Hono<AppEnv>()
	/** POST /setup-email → send the code; needs a new Steam sign-in. */
	.post(
		"/",
		describe({
			errors: [
				{ code: "REAUTH_REQUIRED", status: 403 },
				{ code: "NO_EMAIL_NEEDED", status: 409 },
				{ code: "CODE_RECENT", status: 429 },
				{ code: "EMAIL_DISABLED", status: 503 },
			],
			response: twoStepStatusSchema,
			summary: "Email the one-time code for a first two-step method",
			tags: ["core"],
		}),
		requireStaffAccount,
		rateLimit({ key: "core.two-step.email", max: 10, windowMs: 60 * 60_000 }),
		once,
		async (c) => {
			const who = whoOf(c);
			const row = await loadTwoStep(who.userId);
			const email = await setupEmailOf(who, row);
			if (!email) {
				throw new HttpError(
					409,
					"NO_EMAIL_NEEDED",
					"This account does not need a code by email"
				);
			}
			if (email.state !== "done") {
				requireNewSignIn(c, row);
				await sendSetupEmail(who);
				await logStaffAction(
					staffActorOf(c),
					"asked for the email code to set up two-step sign-in"
				);
			}
			return c.json(await statusOf(c));
		}
	)
	/** POST /setup-email/confirm { code } → this session may set up now. */
	.post(
		"/confirm",
		describe({
			errors: [{ code: "WRONG_CODE", status: 400 }],
			response: twoStepStatusSchema,
			summary: "Use the emailed code for a first two-step method",
			tags: ["core"],
		}),
		requireStaffAccount,
		rateLimit({
			key: "core.two-step.email-code",
			max: 20,
			windowMs: 10 * 60_000,
		}),
		once,
		validate("json", z.object({ code: typedCode })),
		async (c) => {
			await passSetupEmail(whoOf(c), c.req.valid("json").code);
			await logStaffAction(
				staffActorOf(c),
				"used the email code to set up two-step sign-in"
			);
			return c.json(await statusOf(c));
		}
	);
