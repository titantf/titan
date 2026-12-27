// Your data (/settings/data): the self-service export and deletion of the
// signed-in player's account. Rules in services/core/account-data.
//
//   GET    /api/core/account              deletion status, blockers, fresh sign-in
//   POST   /api/core/account/export       a download link (fresh sign-in)
//   GET    /api/core/account/export/:id   the JSON file (fresh sign-in)
//   POST   /api/core/account/deletion     confirm a deletion in 14 days (fresh sign-in)
//   DELETE /api/core/account/deletion     cancel it (signed in is enough)
import {
	ACCOUNT_DELETION_WAIT_DAYS,
	accountDataStatusSchema,
	accountDeleteCancelSchema,
	accountDeleteRequestSchema,
	accountDeleteResultSchema,
	accountExportLinkSchema,
	accountExportSchema,
	DELETION_RECORD_YEARS,
	EXPORT_WINDOW_MINUTES,
} from "@hype/contracts/account-data";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { z } from "zod";

import { HttpError } from "../../lib/errors";
import { isFreshSignIn, requireFreshSignIn } from "../../lib/fresh-sign-in";
import {
	type AppEnv,
	currentUser,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	buildAccountExport,
	createExportLink,
	exportFileName,
	openExportLink,
	useExportLink,
} from "../../services/core/account-data/export";
import {
	blockersOf,
	cancelDeletion,
	pendingDeletionOf,
	requestDeletion,
} from "../../services/core/account-data/requests";
import { notify } from "../../services/core/notifications";

const tags = ["core"];

const REAUTH = {
	code: "REAUTH_REQUIRED",
	description:
		"The sign-in is older than 10 minutes: sign in with Steam again.",
	status: 403,
};
const RATE_LIMITED = { code: "RATE_LIMITED", status: 429 };

interface AccountUser {
	createdAt?: Date | string | null;
	id: string;
	name?: string | null;
	role?: string | null;
	steamId?: string | null;
}

/** The account asking; the SteamID from the profile when the user row has none. */
const actorOf = (user: AccountUser, profileSteamId?: string | null) => ({
	steamId: user.steamId ?? profileSteamId ?? null,
	userId: user.id,
});

/**
 * Gives back the player's link while it works, so asking again after a lost
 * answer never meets the "one export" limit below it (#1721).
 */
const sameExportLink = createMiddleware<AppEnv>(async (c, next) => {
	const link = await openExportLink(currentUser(c).id);
	if (link) {
		return c.json(link);
	}
	await next();
});

export const accountDataRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			response: accountDataStatusSchema,
			summary: "Your data: deletion status and what stops a deletion",
			tags,
		}),
		requireUser,
		async (c) => {
			const user = currentUser(c) as AccountUser;
			const [blockers, pending] = await Promise.all([
				blockersOf(user.id),
				pendingDeletionOf(user.id),
			]);
			return c.json(
				accountDataStatusSchema.parse({
					blockers,
					freshSignIn: isFreshSignIn(
						c.get("session") as Parameters<typeof isFreshSignIn>[0]
					),
					keepYears: DELETION_RECORD_YEARS,
					pending,
					waitDays: ACCOUNT_DELETION_WAIT_DAYS,
				})
			);
		}
	)
	.post(
		"/export",
		describe({
			description:
				"A link of yours that still works is given back with 200 and does not count as another export.",
			errors: [REAUTH, RATE_LIMITED],
			response: accountExportLinkSchema,
			status: 201,
			summary: "Ask for a copy of your data (a download link)",
			tags,
		}),
		requireUser,
		requireFreshSignIn,
		sameExportLink,
		rateLimit({
			key: "core.account-export",
			max: 1,
			windowMs: EXPORT_WINDOW_MINUTES * 60_000,
		}),
		idempotent({ required: false }),
		async (c) => {
			const user = currentUser(c);
			return c.json(await createExportLink(user.id), 201);
		}
	)
	.get(
		"/export/:id",
		describe({
			contentType: "application/json",
			description:
				"Sent as a file download (Content-Disposition: attachment, never cached). The file is built when it is downloaded.",
			errors: [
				REAUTH,
				RATE_LIMITED,
				{
					code: "EXPORT_EXPIRED",
					description: "Not your link, or it has expired.",
					status: 404,
				},
			],
			response: accountExportSchema,
			summary: "Download a copy of your data",
			tags,
		}),
		requireUser,
		requireFreshSignIn,
		rateLimit({
			key: "core.account-export-download",
			max: 5,
			windowMs: 10 * 60_000,
		}),
		validate("param", z.object({ id: objectId })),
		async (c) => {
			const user = currentUser(c) as AccountUser;
			const { id } = c.req.valid("param");
			if (!(await useExportLink(id, user.id))) {
				throw new HttpError(
					404,
					"EXPORT_EXPIRED",
					"This download link has expired. Ask for a new copy of your data."
				);
			}
			const profile = c.get("profile");
			const now = new Date();
			const file = await buildAccountExport({
				createdAt: user.createdAt ? new Date(user.createdAt) : null,
				name: profile?.name ?? user.name ?? "",
				role: user.role ?? "user",
				steamId: user.steamId ?? profile?.steamId ?? null,
				userId: user.id,
			});
			await notify({
				href: "/settings/data",
				message:
					"A copy of your data was downloaded. If this was not you, sign out of every device in Settings, Sessions.",
				push: false,
				recipientId: user.id,
				title: "Your data was downloaded",
				type: "account.export-downloaded",
			}).catch(() => undefined);
			return c.body(JSON.stringify(file, null, 2), 200, {
				"Cache-Control": "no-store",
				"Content-Disposition": `attachment; filename="${exportFileName(now)}"`,
				"Content-Type": "application/json; charset=utf-8",
				"X-Content-Type-Options": "nosniff",
			});
		}
	)
	.post(
		"/deletion",
		describe({
			errors: [
				REAUTH,
				RATE_LIMITED,
				{
					code: "ACCOUNT_BLOCKED",
					description: "Open items first: `details.blockers`.",
					status: 409,
				},
				{
					code: "BANNED",
					description: "Banned accounts ask staff.",
					status: 403,
				},
				{
					code: "DELETION_PENDING",
					description: "A deletion is already waiting.",
					status: 409,
				},
			],
			response: accountDeleteResultSchema,
			status: 201,
			summary: `Delete your account in ${ACCOUNT_DELETION_WAIT_DAYS} days`,
			tags,
		}),
		requireUser,
		requireFreshSignIn,
		rateLimit({ key: "core.account-delete", max: 5, windowMs: 60 * 60_000 }),
		idempotent({ required: false }),
		validate("json", accountDeleteRequestSchema),
		async (c) => {
			const user = currentUser(c) as AccountUser;
			const actor = actorOf(user, c.get("profile")?.steamId);
			return c.json(await requestDeletion(actor), 201);
		}
	)
	.delete(
		"/deletion",
		describe({
			errors: [
				RATE_LIMITED,
				{
					code: "DELETION_STARTED",
					description: "It already began to erase and goes on.",
					status: 409,
				},
				{
					code: "NO_DELETION",
					description: "No deletion is waiting.",
					status: 404,
				},
			],
			response: accountDeleteCancelSchema,
			summary: "Cancel a waiting account deletion",
			tags,
		}),
		requireUser,
		rateLimit({
			key: "core.account-delete-cancel",
			max: 10,
			windowMs: 60 * 60_000,
		}),
		async (c) => {
			const user = currentUser(c);
			if (!(await cancelDeletion(user.id))) {
				if (await pendingDeletionOf(user.id)) {
					throw new HttpError(
						409,
						"DELETION_STARTED",
						"Your account is already being deleted. This can no longer be cancelled."
					);
				}
				throw new HttpError(
					404,
					"NO_DELETION",
					"No account deletion is waiting."
				);
			}
			return c.json({ cancelled: true as const });
		}
	);
