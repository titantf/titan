// Two-step sign-in of staff accounts (#484), at /api/core/two-step. Open to a
// staff session while the admin gate is closed, because this is where it
// opens. The answers hold keys and recovery codes, so they are never stored
// for idempotent replay: a repeated request gets 409 instead of the codes.
//
// What each change asks for:
// - the first method: a Steam sign-in from the last 10 minutes and, when the
//   account has a confirmed email, the code sent there (./two-step-email.ts);
// - another method, new recovery codes, removing one of several: a check from
//   the last 30 minutes;
// - removing the last method: a check made for exactly that, every time.
import { PASSKEY_NAME_MAX } from "@hype/contracts/two-step";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	HttpError,
	objectId,
	rateLimit,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import { requireStaffAccount } from "../../lib/staff-gate";
import { logStaffAction } from "../../services/admin/logs";
import { finishApp, removeApp, startApp } from "../../services/two-step/app";
import { checkCode } from "../../services/two-step/checks";
import {
	addPasskey,
	checkPasskey,
	passkeyPrompt,
	passkeyRegistration,
	removePasskey,
} from "../../services/two-step/passkeys";
import { recordProof } from "../../services/two-step/proofs";
import {
	hasMethod,
	loadTwoStep,
	makeRecoveryCodes,
	recoveryLeft,
} from "../../services/two-step/store";
import {
	accountName,
	added,
	allowChange,
	allowRemoval,
	failed,
	METHOD_NAMES,
	notRemoved,
	quietUntil,
	removed,
	statusOf,
	tell,
	whoOf,
} from "./two-step-changes";
import { setupEmailRoutes } from "./two-step-email";
import {
	appSetupSchema,
	changedSchema,
	confirmBody,
	confirmResultSchema,
	optionsSchema,
	passkeyAnswer,
	twoStepStatusSchema,
	typedCode,
} from "./two-step-schemas";

const CONFIRM_ERROR = { code: "TWO_STEP_REQUIRED", status: 403 } as const;
const EMAIL_ERROR = { code: "TWO_STEP_EMAIL_NEEDED", status: 403 } as const;
const WRONG_CODE_ERROR = { code: "WRONG_CODE", status: 400 } as const;
const REMOVAL_ERRORS = [
	CONFIRM_ERROR,
	{ code: "NOT_FOUND", status: 404 },
	{ code: "CONFLICT", status: 409 },
] as const;

const changes = rateLimit({
	key: "core.two-step.change",
	max: 30,
	windowMs: 60 * 60_000,
});
const checks = rateLimit({
	key: "core.two-step.confirm",
	max: 30,
	windowMs: 10 * 60_000,
});

const once = idempotent({ maxStoredBytes: 0 });

export const twoStepRoutes = new Hono<AppEnv>()
	.route("/setup-email", setupEmailRoutes)
	/** GET /api/core/two-step → what the staff account has set up. */
	.get(
		"/",
		describe({
			response: twoStepStatusSchema,
			summary: "Two-step sign-in of the signed-in staff account",
			tags: ["core"],
		}),
		requireStaffAccount,
		async (c) => c.json(await statusOf(c))
	)
	/** POST /app/start → a new key and QR code; nothing changes yet. */
	.post(
		"/app/start",
		describe({
			errors: [CONFIRM_ERROR, EMAIL_ERROR],
			response: appSetupSchema,
			summary: "Start setting up an authenticator app",
			tags: ["core"],
		}),
		requireStaffAccount,
		changes,
		once,
		async (c) => {
			await allowChange(c);
			c.header("Cache-Control", "no-store");
			return c.json(await startApp(whoOf(c).userId, accountName(c)));
		}
	)
	/** POST /app/verify { code } → the first right code switches the app on. */
	.post(
		"/app/verify",
		describe({
			errors: [CONFIRM_ERROR, EMAIL_ERROR, WRONG_CODE_ERROR],
			response: changedSchema,
			summary: "Switch the authenticator app on with its first code",
			tags: ["core"],
		}),
		requireStaffAccount,
		changes,
		once,
		validate("json", z.object({ code: typedCode })),
		async (c) => {
			const before = await allowChange(c);
			await finishApp(whoOf(c).userId, c.req.valid("json").code);
			c.header("Cache-Control", "no-store");
			return c.json(await added(c, before, "an authenticator app"));
		}
	)
	.delete(
		"/app",
		describe({
			errors: [...REMOVAL_ERRORS],
			response: changedSchema,
			summary: "Remove the authenticator app",
			tags: ["core"],
		}),
		requireStaffAccount,
		changes,
		once,
		async (c) => {
			const { found, last } = await allowRemoval(c, (row) => Boolean(row.app));
			if (!(await removeApp(whoOf(c).userId, { last }))) {
				throw notRemoved(found, "No authenticator app is set up");
			}
			return c.json(await removed(c, "the authenticator app"));
		}
	)
	/** POST /passkeys/options → what the browser needs to make a passkey. */
	.post(
		"/passkeys/options",
		describe({
			errors: [CONFIRM_ERROR, EMAIL_ERROR],
			response: optionsSchema,
			summary: "Start adding a passkey",
			tags: ["core"],
		}),
		requireStaffAccount,
		changes,
		once,
		async (c) => {
			await allowChange(c);
			const options = await passkeyRegistration(whoOf(c), accountName(c));
			return c.json({ ...options } as Record<string, unknown>);
		}
	)
	.post(
		"/passkeys",
		describe({
			errors: [CONFIRM_ERROR, EMAIL_ERROR, WRONG_CODE_ERROR],
			response: changedSchema,
			summary: "Add the passkey the browser made",
			tags: ["core"],
		}),
		requireStaffAccount,
		changes,
		once,
		validate(
			"json",
			z.object({
				name: z.string().max(PASSKEY_NAME_MAX).default("Passkey"),
				response: passkeyAnswer,
			})
		),
		async (c) => {
			const before = await allowChange(c);
			const name = await addPasskey(whoOf(c), c.req.valid("json"));
			c.header("Cache-Control", "no-store");
			return c.json(await added(c, before, `the passkey "${name}"`));
		}
	)
	.delete(
		"/passkeys/:id",
		describe({
			errors: [...REMOVAL_ERRORS],
			response: changedSchema,
			summary: "Remove a passkey",
			tags: ["core"],
		}),
		requireStaffAccount,
		changes,
		once,
		validate("param", z.object({ id: objectId })),
		async (c) => {
			const id = c.req.valid("param").id.toLowerCase();
			const { found, last } = await allowRemoval(c, (row) =>
				row.passkeys.some((key) => String(key._id) === id)
			);
			const name = await removePasskey(whoOf(c).userId, id, { last });
			if (name === null) {
				throw notRemoved(found, "Passkey not found");
			}
			return c.json(await removed(c, `the passkey "${name}"`));
		}
	)
	/** POST /recovery-codes → ten new codes; the old ones stop working. */
	.post(
		"/recovery-codes",
		describe({
			errors: [CONFIRM_ERROR],
			response: changedSchema,
			summary: "Make new recovery codes",
			tags: ["core"],
		}),
		requireStaffAccount,
		changes,
		once,
		async (c) => {
			const row = await allowChange(c);
			if (!hasMethod(row)) {
				throw new HttpError(
					409,
					"NO_METHOD",
					"Add an authenticator app or a passkey first"
				);
			}
			const recoveryCodes = await makeRecoveryCodes(whoOf(c).userId);
			await tell(
				c,
				"made new two-step recovery codes",
				"You made new recovery codes. The old ones no longer work."
			);
			c.header("Cache-Control", "no-store");
			return c.json({ recoveryCodes, status: await statusOf(c) });
		}
	)
	/** POST /confirm/options → the passkey prompt for a check. */
	.post(
		"/confirm/options",
		describe({
			errors: [{ code: "NO_PASSKEY", status: 409 }],
			response: optionsSchema,
			summary: "Start a check with a passkey",
			tags: ["core"],
		}),
		requireStaffAccount,
		checks,
		once,
		async (c) => {
			const options = await passkeyPrompt(whoOf(c));
			return c.json({ ...options } as Record<string, unknown>);
		}
	)
	/**
	 * POST /confirm { kind, code | response, action? } → "it's me". `action` is
	 * `error.details.action` of the refused request, for one that always asks.
	 */
	.post(
		"/confirm",
		describe({
			errors: [WRONG_CODE_ERROR, { code: "TWO_STEP_LOCKED", status: 429 }],
			response: confirmResultSchema,
			summary: "Confirm it's you with the second step",
			tags: ["core"],
		}),
		requireStaffAccount,
		checks,
		once,
		validate("json", confirmBody),
		async (c) => {
			const body = c.req.valid("json");
			const who = whoOf(c);
			const now = new Date();
			try {
				if (body.kind === "passkey") {
					await checkPasskey(who, body.response, now);
				} else {
					await checkCode(who.userId, body.kind, body.code, now);
				}
			} catch (error) {
				await failed(c, body.kind, error);
			}
			await recordProof(who, body.action ?? null, now);
			const left =
				body.kind === "recovery"
					? recoveryLeft(await loadTwoStep(who.userId))
					: null;
			if (left === null) {
				await logStaffAction(
					staffActorOf(c),
					`confirmed it's them with a two-step check (${METHOD_NAMES[body.kind]})`
				);
			} else {
				await tell(
					c,
					`used a two-step recovery code (${left} left)`,
					`A recovery code was used on your account. ${left} left.`
				);
			}
			return c.json({
				confirmedUntil: quietUntil(now).toISOString(),
				recoveryLeft: left,
			});
		}
	);
