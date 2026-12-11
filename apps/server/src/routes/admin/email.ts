// Staff email (/api/admin/email, Admin → People → Staff email): each admin's
// handle@titan.tf, forwarded by Cloudflare Email Routing to an inbox of their
// own. Inbound forwarding only. Admins manage their own address (`/me`),
// owners (root) everyone's (`/users/:userId`) and the rules set up in
// Cloudflare outside hype (`/outside/:ruleId`). Every change is in the staff
// log. Without the Cloudflare settings GET says what is missing and every
// change answers 503 EMAIL_ROUTING_NOT_CONFIGURED.
import {
	staffEmailInputSchema,
	staffEmailLinkSchema,
	staffEmailOutsideDeleteSchema,
	staffEmailOverviewSchema,
	staffEmailRemoveSchema,
	staffEmailResultSchema,
} from "@hype/contracts/staff-email";
import { Hono } from "hono";
import { z } from "zod";
import type { AppContext, AppEnv } from "../../lib/http";
import {
	currentUser,
	objectId,
	rateLimit,
	requireRole,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import type { RouteError } from "../../lib/route-meta";
import { describe } from "../../lib/route-meta";
import {
	deleteOutsideRule,
	linkOutsideRule,
	removeStaffEmail,
	resendVerification,
} from "../../services/admin/email/actions";
import {
	loadEmailTarget,
	setStaffEmail,
	staffEmailOverview,
	syncStaffEmail,
} from "../../services/admin/email/service";
import type { Viewer } from "../../services/admin/email/view";
import { actorOf, isRoot } from "./shared";

const NOT_CONFIGURED: RouteError = {
	code: "EMAIL_ROUTING_NOT_CONFIGURED",
	description:
		"CLOUDFLARE_EMAIL_ROUTING_TOKEN, CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_ZONE_ID is not set on the server",
	status: 503,
};
const CLOUDFLARE: RouteError[] = [
	{ code: "CLOUDFLARE_ERROR", status: 502 },
	{ code: "CLOUDFLARE_FORBIDDEN", status: 502 },
	{ code: "CLOUDFLARE_UNREACHABLE", status: 504 },
];
const NO_EMAIL: RouteError = { code: "NO_STAFF_EMAIL", status: 404 };
const SET_ERRORS: RouteError[] = [
	NOT_CONFIGURED,
	...CLOUDFLARE,
	{ code: "INVALID_HANDLE", status: 400 },
	{ code: "INVALID_DESTINATION", status: 400 },
	{ code: "HANDLE_TAKEN", status: 409 },
	{ code: "NOT_ADMIN", status: 409 },
];
const SYNC_ERRORS = [NOT_CONFIGURED, ...CLOUDFLARE, NO_EMAIL];
const RESEND_ERRORS: RouteError[] = [
	...SYNC_ERRORS,
	{ code: "ALREADY_VERIFIED", status: 409 },
	{ code: "DESTINATION_IN_USE", status: 409 },
];
const OUTSIDE_ERRORS: RouteError[] = [
	NOT_CONFIGURED,
	...CLOUDFLARE,
	{ code: "RULE_NOT_FOUND", status: 404 },
	{ code: "RULE_LINKED", status: 409 },
];

/** Every change that calls Cloudflare: 30 per 10 minutes per staff member. */
const cloudflareLimit = () =>
	rateLimit({ key: "admin.email", max: 30, windowMs: 10 * 60_000 });
/** Each resend mails the destination: 5 per hour per staff member. */
const resendLimit = () =>
	rateLimit({ key: "admin.email.resend", max: 5, windowMs: 60 * 60_000 });

const userParam = z.object({ userId: objectId });
const ruleParam = z.object({
	ruleId: z.string().regex(/^[a-zA-Z0-9]{1,64}$/u, "Invalid rule id"),
});

const viewerOf = (c: AppContext): Viewer => ({
	id: currentUser(c).id,
	root: isRoot(c),
});

const myTarget = (c: AppContext) => loadEmailTarget(currentUser(c).id);

export const emailRoutes = new Hono<AppEnv>()
	/** GET /api/admin/email: own address; owners also every member and outside rule. */
	.get(
		"/email",
		describe({
			response: staffEmailOverviewSchema,
			summary: "Staff email addresses (handle@titan.tf forwarding)",
		}),
		requireRole("admin"),
		async (c) => c.json(await staffEmailOverview(viewerOf(c)))
	)
	/** PUT /api/admin/email/me { handle, destination } (admin+): set your own address. */
	.put(
		"/email/me",
		describe({
			errors: SET_ERRORS,
			response: staffEmailResultSchema,
			summary: "Set your staff email address",
		}),
		requireRole("admin"),
		idempotent(),
		cloudflareLimit(),
		validate("json", staffEmailInputSchema),
		async (c) => {
			const email = await setStaffEmail(
				actorOf(c),
				await myTarget(c),
				c.req.valid("json"),
				viewerOf(c)
			);
			return c.json({ email });
		}
	)
	/** POST /api/admin/email/me/sync (admin+): re-check verification, turn forwarding on. */
	.post(
		"/email/me/sync",
		describe({
			errors: SYNC_ERRORS,
			response: staffEmailResultSchema,
			summary: "Check your staff email with Cloudflare again",
		}),
		requireRole("admin"),
		idempotent(),
		cloudflareLimit(),
		async (c) => {
			const email = await syncStaffEmail(
				actorOf(c),
				await myTarget(c),
				viewerOf(c)
			);
			return c.json({ email });
		}
	)
	/** POST /api/admin/email/me/resend (admin+): new verification link. */
	.post(
		"/email/me/resend",
		describe({
			errors: RESEND_ERRORS,
			response: staffEmailResultSchema,
			summary: "Send Cloudflare's verification link again",
		}),
		requireRole("admin"),
		idempotent(),
		resendLimit(),
		async (c) => {
			const email = await resendVerification(
				actorOf(c),
				await myTarget(c),
				viewerOf(c)
			);
			return c.json({ email });
		}
	)
	/** DELETE /api/admin/email/me (admin+): remove your address (not one set up outside hype). */
	.delete(
		"/email/me",
		describe({
			errors: [...SYNC_ERRORS, { code: "OWNER_ONLY", status: 403 }],
			response: staffEmailResultSchema,
			summary: "Remove your staff email address",
		}),
		requireRole("admin"),
		idempotent(),
		cloudflareLimit(),
		async (c) => {
			await removeStaffEmail(actorOf(c), await myTarget(c), {
				asOwner: isRoot(c),
				deleteOutsideRule: false,
			});
			return c.json({ email: null });
		}
	)
	/** PUT /api/admin/email/users/:userId (root): set a member's address. */
	.put(
		"/email/users/:userId",
		describe({
			errors: [...SET_ERRORS, { code: "NOT_FOUND", status: 404 }],
			response: staffEmailResultSchema,
			summary: "Set a staff member's email address (owner)",
		}),
		requireRole("root"),
		idempotent(),
		cloudflareLimit(),
		validate("param", userParam),
		validate("json", staffEmailInputSchema),
		async (c) => {
			const target = await loadEmailTarget(c.req.valid("param").userId);
			const email = await setStaffEmail(
				actorOf(c),
				target,
				c.req.valid("json"),
				viewerOf(c)
			);
			return c.json({ email });
		}
	)
	/** POST /api/admin/email/users/:userId/sync (root). */
	.post(
		"/email/users/:userId/sync",
		describe({
			errors: SYNC_ERRORS,
			response: staffEmailResultSchema,
			summary: "Check a staff member's email with Cloudflare again (owner)",
		}),
		requireRole("root"),
		idempotent(),
		cloudflareLimit(),
		validate("param", userParam),
		async (c) => {
			const target = await loadEmailTarget(c.req.valid("param").userId);
			const email = await syncStaffEmail(actorOf(c), target, viewerOf(c));
			return c.json({ email });
		}
	)
	/** POST /api/admin/email/users/:userId/resend (root). */
	.post(
		"/email/users/:userId/resend",
		describe({
			errors: RESEND_ERRORS,
			response: staffEmailResultSchema,
			summary: "Send a member's verification link again (owner)",
		}),
		requireRole("root"),
		idempotent(),
		resendLimit(),
		validate("param", userParam),
		async (c) => {
			const target = await loadEmailTarget(c.req.valid("param").userId);
			const email = await resendVerification(actorOf(c), target, viewerOf(c));
			return c.json({ email });
		}
	)
	/**
	 * DELETE /api/admin/email/users/:userId { deleteOutsideRule? } (root).
	 * An address set up outside hype needs deleteOutsideRule: true.
	 */
	.delete(
		"/email/users/:userId",
		describe({
			errors: [...SYNC_ERRORS, { code: "CONFIRM_OUTSIDE_RULE", status: 409 }],
			response: staffEmailResultSchema,
			summary: "Remove a staff member's email address (owner)",
		}),
		requireRole("root"),
		idempotent(),
		cloudflareLimit(),
		validate("param", userParam),
		validate("json", staffEmailRemoveSchema),
		async (c) => {
			const target = await loadEmailTarget(c.req.valid("param").userId);
			await removeStaffEmail(actorOf(c), target, {
				asOwner: true,
				deleteOutsideRule: c.req.valid("json").deleteOutsideRule,
			});
			return c.json({ email: null });
		}
	)
	/** POST /api/admin/email/outside/:ruleId/link { userId } (root). */
	.post(
		"/email/outside/:ruleId/link",
		describe({
			errors: [
				...OUTSIDE_ERRORS,
				{ code: "RULE_NOT_LINKABLE", status: 409 },
				{ code: "ALREADY_HAS_EMAIL", status: 409 },
				{ code: "NOT_ADMIN", status: 409 },
			],
			response: staffEmailResultSchema,
			summary: "Link a rule set up outside hype to a staff member (owner)",
		}),
		requireRole("root"),
		idempotent(),
		cloudflareLimit(),
		validate("param", ruleParam),
		validate("json", staffEmailLinkSchema),
		async (c) => {
			const target = await loadEmailTarget(c.req.valid("json").userId);
			const email = await linkOutsideRule(
				actorOf(c),
				c.req.valid("param").ruleId,
				target,
				viewerOf(c)
			);
			return c.json({ email });
		}
	)
	/** DELETE /api/admin/email/outside/:ruleId { confirmHandle } (root). */
	.delete(
		"/email/outside/:ruleId",
		describe({
			errors: [
				...OUTSIDE_ERRORS,
				{ code: "CONFIRMATION_MISMATCH", status: 400 },
			],
			response: staffEmailResultSchema,
			summary: "Delete a rule set up outside hype (owner)",
		}),
		requireRole("root"),
		idempotent(),
		cloudflareLimit(),
		validate("param", ruleParam),
		validate("json", staffEmailOutsideDeleteSchema),
		async (c) => {
			await deleteOutsideRule(
				actorOf(c),
				c.req.valid("param").ruleId,
				c.req.valid("json").confirmHandle
			);
			return c.json({ email: null });
		}
	);
