// Game-server registry + plugin tokens, and integration config. Staff whose
// grant is limited to some servers see, edit and rotate only those, and do
// not register new ones (docs/game/STAFF-SYNC.md).

import {
	GameServerModel,
	RconCommandModel,
	SERVERS_CONFIG_KEY,
	ServersConfigModel,
} from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";
import { Hono } from "hono";
import { z } from "zod";
import {
	type AppEnv,
	badRequest,
	HttpError,
	notFound,
	requireRole,
	validate,
} from "../../../lib/http";
import { idempotent } from "../../../lib/idempotency";
import { describe } from "../../../lib/route-meta";
import { staffActorOf } from "../../../lib/staff-audit";
import { logStaffAction } from "../../../services/admin/logs";
import {
	assertEveryServerScope,
	assertServersWithinScope,
	staffServerScope,
} from "../../../services/admin/server-scope";
import { assertDevTrustAllowed } from "../../../services/servers/dev-trust";
import {
	getServersConfig,
	isDiscordWebhookUrl,
} from "../../../services/servers/discord";
import { toGameServerDto } from "../../../services/servers/dto";
import { byPlace, staffPlace } from "../../../services/servers/format";
import {
	forgetServerTokens,
	rotateServerToken,
	TOKEN_GRACE_SECONDS,
	TOKEN_IN_GRACE,
} from "../../../services/servers/game";
import { serverLabel } from "../../../services/servers/live";
import { toLiveStatusDto } from "../../../services/servers/live-state/admin";
import { loadLive } from "../../../services/servers/live-state/store";
import { registrySponsors } from "../../../services/servers/sponsored/admin";
import {
	configSchema,
	idParam,
	mask,
	serverPatchSchema,
	serverSchema,
} from "./shared";

const SERVER_ADDRESS_TAKEN = {
	code: "SERVER_ADDRESS_TAKEN",
	description: "A server with this address already exists",
	status: 409,
};
const SERVER_CHANGED = {
	code: "SERVER_CHANGED",
	description: "The server was changed after `version`",
	status: 409,
};

/** An edit: only the changed fields, and the row the form started from. */
const serverEditSchema = serverPatchSchema.extend({
	/** `updatedAt` of the row the form started from; without it nothing is checked. */
	version: z.iso.datetime().optional(),
});

/** Throws the 409 of an address that another server has. */
async function assertAddressFree(
	address: string,
	ownId?: string
): Promise<void> {
	const taken = await GameServerModel.exists({
		address,
		...(ownId ? { _id: { $ne: ownId } } : {}),
	});
	if (taken) {
		throw new HttpError(
			409,
			SERVER_ADDRESS_TAKEN.code,
			SERVER_ADDRESS_TAKEN.description
		);
	}
}

const serverChanged = () =>
	new HttpError(
		409,
		SERVER_CHANGED.code,
		"Somebody changed this server since you opened it. Open it again and make your change once more."
	);

export const registryRoutes = new Hono<AppEnv>()
	/* -------------------------------- registry ------------------------------ */
	.get("/registry", requireRole("admin"), async (c) => {
		const scope = await staffServerScope(staffActorOf(c));
		const servers = (
			await GameServerModel.find({}).select("+apiKeyHash").lean()
		).filter(scope.covers);
		const ids = servers.map((s) => s._id);
		const live = await loadLive(ids);
		const sponsors = await registrySponsors(ids);
		const now = new Date();
		const items = servers.map((s) => {
			const doc = live.get(String(s._id));
			return {
				...toGameServerDto(s),
				lastHeartbeatAt: isoOrNull(doc?.lastSeenAt ?? s.lastHeartbeatAt),
				live: toLiveStatusDto(doc, now),
				// The stored fields stay for the edit form; this is what the list shows.
				place: staffPlace(s, doc?.hostname),
				sponsor: sponsors.get(String(s._id)) ?? null,
			};
		});
		return c.json({
			items: items.toSorted((a, b) => byPlace(a.place, b.place)),
		});
	})
	.post(
		"/registry",
		describe({
			description:
				"The answer has the plugin token, which is shown once: a repeat with the same key answers 409.",
			errors: [SERVER_ADDRESS_TAKEN],
			status: 201,
		}),
		requireRole("admin"),
		idempotent({ maxStoredBytes: 0 }),
		validate("json", serverSchema),
		async (c) => {
			const body = c.req.valid("json");
			await assertEveryServerScope(staffActorOf(c));
			await assertAddressFree(body.address);
			const doc = await GameServerModel.create(body);
			const token = await rotateServerToken(doc._id);
			await logStaffAction(
				staffActorOf(c),
				`registered game server ${serverLabel(doc)} (${doc.address}, ${String(doc._id)}, trust ${doc.trust}) and issued its plugin token`
			);
			// The token was issued after `doc` was read.
			return c.json(
				{ server: { ...toGameServerDto(doc), hasToken: true }, token },
				201
			);
		}
	)
	.patch(
		"/registry/:id",
		describe({ errors: [SERVER_ADDRESS_TAKEN, SERVER_CHANGED] }),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate("json", serverEditSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const { version, ...body } = c.req.valid("json");
			await assertServersWithinScope(staffActorOf(c), [id]);
			if (body.address) {
				await assertAddressFree(body.address, id);
			}
			const current = await GameServerModel.findById(id).lean();
			if (!current) {
				throw notFound("Server not found");
			}
			const before = toGameServerDto(current);
			const readAt = version ? new Date(version) : null;
			if (readAt && readAt.toISOString() !== before.updatedAt) {
				throw serverChanged();
			}
			if (body.address !== undefined || body.locked !== undefined) {
				// A dev server may not move to a public address or lose its lock.
				assertDevTrustAllowed({ ...current, ...body });
			}
			const changed = (Object.keys(body) as (keyof typeof body)[])
				.filter(
					(key) => JSON.stringify(before[key]) !== JSON.stringify(body[key])
				)
				.sort();
			if (changed.length === 0) {
				return c.json(before);
			}
			const doc = await GameServerModel.findOneAndUpdate(
				{ _id: id, ...(readAt ? { updatedAt: readAt } : {}) },
				{ $set: Object.fromEntries(changed.map((key) => [key, body[key]])) },
				{ returnDocument: "after", runValidators: true }
			).lean();
			if (!doc) {
				// Deleted or, with a version, changed since the read above.
				throw readAt ? serverChanged() : notFound("Server not found");
			}
			// Disabling or re-tiering a server must not wait for the token cache.
			forgetServerTokens(doc._id);
			await logStaffAction(
				staffActorOf(c),
				`updated game server ${serverLabel(doc)} (${String(doc._id)}): ${changed.join(", ")}`
			);
			return c.json(toGameServerDto(doc));
		}
	)
	.delete(
		"/registry/:id",
		requireRole("root"),
		idempotent(),
		validate("param", idParam),
		async (c) => {
			const doc = await GameServerModel.findOneAndDelete({
				_id: c.req.valid("param").id,
			}).lean();
			if (!doc) {
				throw notFound("Server not found");
			}
			forgetServerTokens(doc._id);
			// Nobody will ever claim them (#826).
			await RconCommandModel.deleteMany({ issued: false, serverId: doc._id });
			await logStaffAction(
				staffActorOf(c),
				`deleted game server ${serverLabel(doc)} (${doc.address}, ${String(doc._id)})`
			);
			return c.json({ ok: true });
		}
	)
	/**
	 * POST /registry/:id/token { again?, revoke? } — rotate the plugin token
	 * (returned once: a repeat with the same key answers 409). The old token
	 * keeps working for TOKEN_GRACE_SECONDS (deploy window) unless
	 * `revoke: true` (token compromised): then it stops at once. A second new
	 * token in that window needs `again: true`, because the server may still use
	 * the token before the last one, which then stops.
	 */
	.post(
		"/registry/:id/token",
		describe({
			errors: [TOKEN_IN_GRACE],
			summary: "Make a new plugin token for a game server; it is shown once",
		}),
		requireRole("admin"),
		idempotent({ maxStoredBytes: 0 }),
		validate("param", idParam),
		validate(
			"json",
			z.object({
				/** Also while the token before the last one still works. */
				again: z.boolean().optional(),
				revoke: z.boolean().optional(),
			})
		),
		async (c) => {
			const { id } = c.req.valid("param");
			const { again, revoke } = c.req.valid("json");
			await assertServersWithinScope(staffActorOf(c), [id]);
			const token = await rotateServerToken(
				id,
				revoke ? 0 : TOKEN_GRACE_SECONDS,
				new Date(),
				{ keepGrace: !(again || revoke) }
			);
			if (!token) {
				throw notFound("Server not found");
			}
			await logStaffAction(
				staffActorOf(c),
				`${revoke ? "revoked and rotated" : "rotated"} the plugin token of game server ${id}`
			);
			return c.json({ token });
		}
	)

	/* --------------------------------- config ------------------------------- */
	.get("/config", requireRole("root"), async (c) => {
		const config = await getServersConfig();
		return c.json({
			...config,
			mapRequestWebhookUrl: mask(config.mapRequestWebhookUrl),
			patchWebhookUrl: mask(config.patchWebhookUrl),
			seedWebhookUrl: mask(config.seedWebhookUrl),
		});
	})
	.put(
		"/config",
		requireRole("root"),
		idempotent(),
		validate("json", configSchema),
		async (c) => {
			const body = c.req.valid("json");
			for (const key of [
				"seedWebhookUrl",
				"mapRequestWebhookUrl",
				"patchWebhookUrl",
			] as const) {
				const value = body[key];
				if (value && !isDiscordWebhookUrl(value)) {
					throw badRequest(`${key} must be a Discord webhook URL`);
				}
			}
			const before = await ServersConfigModel.findOneAndUpdate(
				{ key: SERVERS_CONFIG_KEY },
				{ $set: body },
				{ upsert: true }
			).lean<Record<string, unknown> | null>();
			// Diff for the audit log; webhook URLs are secrets → "changed".
			const diff = Object.entries(body)
				.filter(([k, v]) => JSON.stringify(before?.[k]) !== JSON.stringify(v))
				.map(([k, v]) =>
					k.endsWith("WebhookUrl")
						? `${k} changed`
						: `${k} ${JSON.stringify(before?.[k] ?? null)} → ${JSON.stringify(v)}`
				);
			await logStaffAction(
				staffActorOf(c),
				`updated the servers config: ${diff.join(", ") || "no change"}`
			);
			return c.json({ ok: true });
		}
	);
