// The machines the game servers run on (titantf/titan#666), managed through
// the panel of each machine (Alchemy, or titan's host agent): status and
// resource use, console, power and backups. Files: ./hosts-files. Mods see
// which servers are connected and how busy they are; the rest needs an admin,
// a restore needs root (HOST_FEATURE_ROLES). Staff whose grant is for some
// servers only see and change those. Every change writes a staff log row, and
// so do an opened and a downloaded file. Nothing is connected until the titan
// server's environment names a panel (services/servers/hosts/targets.ts), and a
// connected server stays read only until its changes are switched on there.
import {
	HOST_BACKUP_NAME_MAX,
	HOST_COMMAND_MAX,
	HOST_CONSOLE_LINES,
	POWER_ACTIONS,
	POWER_REASON_MAX,
	HOST_FEATURE_ROLES as ROLE,
} from "@hype/contracts/staff-server-hosts";
import { isObjectIdString } from "@hype/db/lib/text";
import { type Context, Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { z } from "zod";

import {
	type AppEnv,
	objectId,
	rateLimit,
	requireRole,
	validate,
} from "../../../lib/http";
import { idempotent } from "../../../lib/idempotency";
import { describe } from "../../../lib/route-meta";
import { staffActorOf } from "../../../lib/staff-audit";
import { logStaffAction } from "../../../services/admin/logs";
import {
	assertServersWithinScope,
	staffServerScope,
} from "../../../services/admin/server-scope";
import { staffPlaceShape } from "../../../services/servers/format";
import {
	createBackup,
	deleteBackup,
	HOST_NOT_CONNECTED,
	HOST_READ_ONLY,
	hostConsole,
	hostStatus,
	type LogHost,
	listBackups,
	listHosts,
	PLAYERS_ONLINE,
	restoreBackup,
	sendCommand,
	setPower,
} from "../../../services/servers/hosts";
import {
	HOST_REFUSED,
	HOST_UNREACHABLE,
} from "../../../services/servers/hosts/client";
import { idParam, text } from "./shared";
import { okResponse } from "./staff-content";

const OUTSIDE_STAFF_SCOPE = {
	code: "OUTSIDE_STAFF_SCOPE",
	description: "Your staff role does not cover this server",
	status: 403,
};
/** What every call to a server's panel may answer besides its own errors. */
export const PANEL_ERRORS = [
	OUTSIDE_STAFF_SCOPE,
	HOST_NOT_CONNECTED,
	HOST_UNREACHABLE,
	HOST_REFUSED,
];
export const WRITE_ERRORS = [...PANEL_ERRORS, HOST_READ_ONLY];

export const logAs =
	(c: Context<AppEnv>): LogHost =>
	(action) =>
		logStaffAction(staffActorOf(c), action);

/** Refuses staff whose grant does not cover the server in the address. */
export const requireHostScope = createMiddleware<AppEnv>(async (c, next) => {
	const id = c.req.param("id") ?? "";
	// Anything else is refused by the route's own check of the address.
	if (isObjectIdString(id)) {
		await assertServersWithinScope(staffActorOf(c), [id]);
	}
	await next();
});

/** The answer to a change; `pending` while the machine still works on it. */
export const changeResponse = z.object({
	ok: z.literal(true),
	pending: z.boolean(),
});

const hostResponse = z.object({
	...staffPlaceShape,
	id: z.string(),
	kind: z.enum(["agent", "alchemy"]).nullable(),
	problem: z.string().nullable(),
	writes: z.boolean(),
});
const powerState = z.enum([
	"crashed",
	"installing",
	"running",
	"starting",
	"stopped",
	"stopping",
]);
const statusResponse = z.object({
	host: hostResponse,
	playersOnline: z.number().int().nullable(),
	state: powerState.nullable(),
	stats: z
		.object({
			cpuPercent: z.number(),
			diskTotalBytes: z.number(),
			diskUsedBytes: z.number(),
			memoryBytes: z.number(),
			memoryLimitBytes: z.number(),
			uptimeSeconds: z.number(),
		})
		.nullable(),
});
const backupResponse = z.object({
	createdAt: z.string().nullable(),
	id: z.string(),
	name: z.string(),
	sizeBytes: z.number(),
	status: z.enum([
		"creating",
		"failed",
		"fetching",
		"ready",
		"restoring",
		"uploading",
	]),
});
const backupParam = z.object({
	backupId: z.string().regex(/^[A-Za-z0-9_.-]{1,80}$/, "Not a backup id"),
	id: objectId,
});

/** Needed while players are on, or while their number is not known. */
const forceShape = {
	force: z.boolean().default(false),
	reason: text(POWER_REASON_MAX).default(""),
};

export const hostRoutes = new Hono<AppEnv>()
	.get(
		"/hosts",
		describe({
			response: z.object({ items: z.array(hostResponse) }),
			summary: "Game servers and the panel that manages each one's machine",
		}),
		requireRole(ROLE.status),
		async (c) => {
			const scope = await staffServerScope(staffActorOf(c));
			return c.json(await listHosts(scope.covers));
		}
	)
	.get(
		"/hosts/:id",
		describe({
			errors: PANEL_ERRORS,
			response: statusResponse,
			summary: "Power state, resource use and players of a server's machine",
		}),
		requireRole(ROLE.status),
		requireHostScope,
		validate("param", idParam),
		async (c) => c.json(await hostStatus(c.req.valid("param").id))
	)
	.get(
		"/hosts/:id/console",
		describe({
			errors: PANEL_ERRORS,
			response: z.object({ lines: z.array(z.string()) }),
			summary: "The last lines of a server's console",
		}),
		requireRole(ROLE.console),
		requireHostScope,
		validate("param", idParam),
		validate(
			"query",
			z.object({
				lines: z.coerce
					.number()
					.int()
					.min(1)
					.max(HOST_CONSOLE_LINES)
					.default(HOST_CONSOLE_LINES),
			})
		),
		async (c) =>
			c.json(
				await hostConsole(c.req.valid("param").id, c.req.valid("query").lines)
			)
	)
	.post(
		"/hosts/:id/command",
		describe({
			errors: WRITE_ERRORS,
			response: okResponse,
			summary: "Send one console command (no secrets, no power commands)",
		}),
		requireRole(ROLE.command),
		requireHostScope,
		rateLimit({ key: "servers.hosts-command", max: 30, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		validate(
			"json",
			z.object({ command: z.string().max(HOST_COMMAND_MAX + 50) })
		),
		async (c) => {
			await sendCommand(
				c.req.valid("param").id,
				c.req.valid("json").command,
				logAs(c)
			);
			return c.json({ ok: true as const });
		}
	)
	.post(
		"/hosts/:id/power",
		describe({
			errors: [...WRITE_ERRORS, PLAYERS_ONLINE],
			response: changeResponse,
			summary:
				"Start, restart, stop or force stop a server. Refused while players are on, or while their number is not known, unless forced with a reason.",
		}),
		requireRole(ROLE.power),
		requireHostScope,
		rateLimit({ key: "servers.hosts-power", max: 10, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		validate(
			"json",
			z.object({
				...forceShape,
				action: z.enum(POWER_ACTIONS),
			})
		),
		async (c) => {
			const { id } = c.req.valid("param");
			return c.json(await setPower(id, c.req.valid("json"), logAs(c)));
		}
	)
	.get(
		"/hosts/:id/backups",
		describe({
			errors: PANEL_ERRORS,
			response: z.object({ items: z.array(backupResponse) }),
			summary: "Backups of a server's files",
		}),
		requireRole(ROLE.backups),
		requireHostScope,
		validate("param", idParam),
		async (c) => c.json(await listBackups(c.req.valid("param").id))
	)
	.post(
		"/hosts/:id/backups",
		describe({
			errors: WRITE_ERRORS,
			response: backupResponse,
			status: 201,
			summary: "Start a backup of a server's files",
		}),
		requireRole(ROLE.backups),
		requireHostScope,
		rateLimit({ key: "servers.hosts-backup", max: 5, windowMs: 10 * 60_000 }),
		idempotent(),
		validate("param", idParam),
		validate(
			"json",
			z.object({
				name: text(HOST_BACKUP_NAME_MAX).pipe(
					z.string().min(1, "Give the backup a name")
				),
			})
		),
		async (c) =>
			c.json(
				await createBackup(
					c.req.valid("param").id,
					c.req.valid("json").name,
					logAs(c)
				),
				201
			)
	)
	.post(
		"/hosts/:id/backups/:backupId/restore",
		describe({
			errors: [...WRITE_ERRORS, PLAYERS_ONLINE],
			response: changeResponse,
			summary:
				"Put a backup's files back on the server (replaces its files). Refused while players are on, or while their number is not known, unless forced with a reason.",
		}),
		requireRole(ROLE.backupRestore),
		requireHostScope,
		idempotent(),
		validate("param", backupParam),
		validate("json", z.object(forceShape)),
		async (c) => {
			const { backupId, id } = c.req.valid("param");
			return c.json(
				await restoreBackup(id, backupId, c.req.valid("json"), logAs(c))
			);
		}
	)
	.delete(
		"/hosts/:id/backups/:backupId",
		describe({
			errors: WRITE_ERRORS,
			response: changeResponse,
			summary: "Delete a backup",
		}),
		requireRole(ROLE.backupRestore),
		requireHostScope,
		idempotent(),
		validate("param", backupParam),
		async (c) => {
			const { backupId, id } = c.req.valid("param");
			return c.json(await deleteBackup(id, backupId, logAs(c)));
		}
	);
