// The live console of the game servers (/admin/servers/<server>/console,
// titantf/titan#1748). Admins read and send; moderators what an owner allows
// (services/servers/console/access); players are refused. Staff whose grant
// is limited to some servers see and reach only those.
import {
	CONSOLE_COMMAND_MAX,
	CONSOLE_KINDS,
	CONSOLE_MOD_ACCESS,
	CONSOLE_SEARCH_MAX,
	CONSOLE_SERVERS_MAX,
	type ConsoleFeed,
	type ConsoleHistory,
	type ConsoleKind,
	type ConsoleServer,
	type ConsoleServerList,
} from "@hype/contracts/server-console";
import { GameServerModel, ServerConsoleModel } from "@hype/db";
import { Hono } from "hono";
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
import {
	assertConsole,
	setConsoleModAccess,
} from "../../../services/servers/console/access";
import { sendConsoleCommand } from "../../../services/servers/console/commands";
import {
	markConsoleWatched,
	readConsoleFeed,
	readConsoleHistory,
} from "../../../services/servers/console/store";
import {
	saveConsoleWebhook,
	WEBHOOK_FAILING,
} from "../../../services/servers/console/webhook";
import { isDiscordWebhookUrl } from "../../../services/servers/discord";
import {
	STAFF_PLACE_FIELDS,
	staffPlace,
} from "../../../services/servers/format";
import { getLivePings, serverLabel } from "../../../services/servers/live";
import { idParam } from "./shared";

const okResponse = z.object({ ok: z.literal(true) });
const kindSchema = z.enum(CONSOLE_KINDS);
const lineSchema = z.object({
	by: z.string().optional(),
	kind: kindSchema,
	seq: z.number(),
	t: z.number(),
	text: z.string(),
});
const listResponse = z.object({
	access: z.object({
		commands: z.enum(["all", "jobs", "none"]),
		mods: z.enum(CONSOLE_MOD_ACCESS),
	}),
	servers: z.array(
		z.object({
			address: z.string(),
			countryId: z.string(),
			id: z.string(),
			label: z.string(),
			map: z.string(),
			name: z.string(),
			online: z.boolean(),
			seenAt: z.string().nullable(),
			webhook: z
				.object({
					failing: z.boolean(),
					kinds: z.array(kindSchema),
					set: z.boolean(),
				})
				.nullable(),
		})
	),
});
const feedResponse = z.object({
	servers: z.array(
		z.object({
			cursor: z.number(),
			gap: z.boolean(),
			lines: z.array(lineSchema),
			seenAt: z.string().nullable(),
			serverId: z.string(),
		})
	),
});
const historyResponse = z.object({
	before: z.number().nullable(),
	lines: z.array(lineSchema),
});

/** `a,b,c`: several values in one query field. */
const commaList = z
	.string()
	.max(1000)
	.transform((text) => text.split(","));
const serversQuery = z.object({
	/** The cursor of each server, in the same order; empty = its newest lines. */
	after: commaList
		.pipe(z.array(z.string().regex(/^\d{0,15}$/)).max(CONSOLE_SERVERS_MAX))
		.optional(),
	servers: commaList.pipe(z.array(objectId).min(1).max(CONSOLE_SERVERS_MAX)),
});
const historyQuery = z.object({
	before: z.coerce.number().int().positive().optional(),
	kinds: commaList
		.pipe(z.array(kindSchema).max(CONSOLE_KINDS.length))
		.optional(),
	q: z.string().trim().max(CONSOLE_SEARCH_MAX).default(""),
	server: objectId,
});

const NOT_ALLOWED = { code: "CONSOLE_NOT_ALLOWED", status: 403 };

export const consoleRoutes = new Hono<AppEnv>()
	/** GET /console/servers — the servers to pick from, and what you may do. */
	.get(
		"/console/servers",
		describe({
			errors: [NOT_ALLOWED],
			response: listResponse,
			summary: "Servers with a live console, and what the caller may do",
		}),
		requireRole("mod"),
		async (c) => {
			const access = await assertConsole(c, "read");
			const scope = await staffServerScope(staffActorOf(c));
			const nodes = (
				await GameServerModel.find({})
					.select(`${STAFF_PLACE_FIELDS} legacyId tags`)
					.lean()
			).filter(scope.covers);
			const ids = nodes.map((node) => node._id);
			const [pings, states] = await Promise.all([
				getLivePings(Date.now(), ids),
				ServerConsoleModel.find({ serverId: { $in: ids } }).lean(),
			]);
			const pingOf = new Map(pings.map((p) => [String(p.serverId), p]));
			const stateOf = new Map(states.map((s) => [String(s.serverId), s]));
			const servers = nodes.map((node): ConsoleServer => {
				const id = String(node._id);
				const ping = pingOf.get(id);
				const state = stateOf.get(id);
				return {
					address: node.address,
					countryId: node.countryId ?? "",
					id,
					label: serverLabel(node),
					map: ping?.map ?? "",
					// The registry's name first, as on every staff list: servers of
					// one game mode call themselves the same.
					name: staffPlace(node, ping?.hostname).name,
					online: Boolean(ping),
					seenAt: state?.lastAt?.toISOString() ?? null,
					webhook:
						access.commands === "all"
							? {
									failing: (state?.webhookFailures ?? 0) >= WEBHOOK_FAILING,
									kinds: (state?.webhookKinds ?? []) as ConsoleKind[],
									set: state?.webhookSet ?? false,
								}
							: null,
				};
			});
			servers.sort(
				(a, b) =>
					Number(b.online) - Number(a.online) ||
					a.label.localeCompare(b.label, undefined, { numeric: true })
			);
			return c.json({ access, servers } satisfies ConsoleServerList);
		}
	)
	/** GET /console/lines — what is new since the cursors; the page asks every 2 s. */
	.get(
		"/console/lines",
		describe({
			errors: [NOT_ALLOWED],
			response: feedResponse,
			summary: "New console lines of up to eight servers",
		}),
		requireRole("mod"),
		rateLimit({ key: "servers.console.lines", max: 240, windowMs: 60_000 }),
		validate("query", serversQuery),
		async (c) => {
			await assertConsole(c, "read");
			const { after = [], servers } = c.req.valid("query");
			await assertServersWithinScope(staffActorOf(c), servers);
			const [parts] = await Promise.all([
				readConsoleFeed(
					servers,
					after.map((cursor) => (cursor === "" ? null : Number(cursor)))
				),
				markConsoleWatched(servers),
			]);
			return c.json({ servers: parts } satisfies ConsoleFeed);
		}
	)
	/** GET /console/history — older lines of one server, searched on the server. */
	.get(
		"/console/history",
		describe({
			errors: [NOT_ALLOWED],
			response: historyResponse,
			summary: "Older console lines of one server, filtered",
		}),
		requireRole("mod"),
		rateLimit({ key: "servers.console.history", max: 60, windowMs: 60_000 }),
		validate("query", historyQuery),
		async (c) => {
			await assertConsole(c, "read");
			const { before, kinds = [], q, server } = c.req.valid("query");
			await assertServersWithinScope(staffActorOf(c), [server]);
			const history = await readConsoleHistory(server, before ?? null, {
				kinds,
				q,
			});
			return c.json(history satisfies ConsoleHistory);
		}
	)
	/** POST /console/command { serverId, command, confirmed } — run a command. */
	.post(
		"/console/command",
		describe({
			errors: [
				{ code: "COMMAND_REFUSED", status: 400 },
				NOT_ALLOWED,
				{ code: "COMMAND_NOT_ALLOWED", status: 403 },
				{ code: "CONFIRM_NEEDED", status: 409 },
			],
			response: z.object({ id: z.string() }),
			status: 201,
			summary: "Send a command to a server's console",
		}),
		requireRole("mod"),
		rateLimit({ key: "servers.rcon", max: 30, windowMs: 60_000 }),
		idempotent(),
		validate(
			"json",
			z.object({
				command: z.string().min(1).max(CONSOLE_COMMAND_MAX),
				/** The caller saw the warning of this command and said yes. */
				confirmed: z.boolean().default(false),
				serverId: objectId,
			})
		),
		async (c) => {
			const access = await assertConsole(c, "send");
			const actor = staffActorOf(c);
			const input = c.req.valid("json");
			await assertServersWithinScope(actor, [input.serverId]);
			return c.json(await sendConsoleCommand(actor, access, input), 201);
		}
	)
	/** PUT /console/access { mods } — what moderators may do here (owners). */
	.put(
		"/console/access",
		describe({
			response: okResponse,
			summary: "Set what moderators may do in the live console",
		}),
		requireRole("root"),
		idempotent(),
		validate("json", z.object({ mods: z.enum(CONSOLE_MOD_ACCESS) })),
		async (c) => {
			const { mods } = c.req.valid("json");
			await setConsoleModAccess(mods);
			await logStaffAction(
				staffActorOf(c),
				`set the live console for moderators to "${mods}"`
			);
			return c.json({ ok: true as const });
		}
	)
	/** PUT /console/:id/webhook — the Discord channel that gets the console. */
	.put(
		"/console/:id/webhook",
		describe({
			errors: [
				{ code: "WEBHOOK_REFUSED", status: 400 },
				{ code: "WEBHOOK_MISSING", status: 400 },
			],
			response: okResponse,
			summary: "Set, change or remove the Discord webhook of a console",
		}),
		requireRole("admin"),
		rateLimit({ key: "servers.console.webhook", max: 10, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		validate(
			"json",
			z.object({
				/** Left out = keep the stored one; null = remove it. */
				address: z
					.string()
					.trim()
					.max(300)
					.refine(isDiscordWebhookUrl, "Paste a Discord webhook address")
					.nullable()
					.optional(),
				/** Empty = every line. */
				kinds: z.array(kindSchema).max(CONSOLE_KINDS.length).default([]),
			})
		),
		async (c) => {
			const { id } = c.req.valid("param");
			const { address, kinds } = c.req.valid("json");
			const actor = staffActorOf(c);
			await assertServersWithinScope(actor, [id]);
			const label = await saveConsoleWebhook(id, { address, kinds });
			const what = kinds.length ? kinds.join(", ") : "all lines";
			await logStaffAction(
				actor,
				address === null
					? `removed the console webhook of Server #${label}`
					: `${address ? "set" : "changed"} the console webhook of Server #${label} (${what})`
			);
			return c.json({ ok: true as const });
		}
	);
