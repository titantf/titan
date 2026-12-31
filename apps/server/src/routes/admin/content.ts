// Site alerts (alert.php, external/admin/alert.php) and Discord announcements
// (discord.php, external/admin/discord.php, discord_api.php).
import {
	alertInputSchema,
	DEFAULT_DISCORD_COLOR,
	discordAnnounceSchema,
	discordEmbedSchema,
	promoInputSchema,
	SITE_ALERT_KEY_VALUES,
	SITE_PROMO_KEY_VALUES,
} from "@hype/contracts/admin";
import { isDomainError } from "@hype/contracts/errors";
import { type Context, Hono } from "hono";
import { z } from "zod";

import { ENV } from "../../env.server";
import {
	type AppEnv,
	cacheFor,
	currentUser,
	rateLimit,
	requireAccess,
	requireRole,
	safeEqual,
	unauthorized,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe, documentAuth } from "../../lib/route-meta";
import { renderMarkdown } from "../../lib/sanitize";
import { getAlerts, setPromo, updateAlert } from "../../services/admin/alerts";
import {
	DISCORD_UNCLEAR,
	type DiscordChannel,
	type DiscordEmbedInput,
	listChannels,
	postAnnouncement,
} from "../../services/admin/discord";
import { logStaffAction } from "../../services/admin/logs";
import { actorOf } from "./shared";

const okResponse = z.object({ ok: z.literal(true) });

/** Posts to Discord. One that may be out is never sent again with its key. */
async function announce(
	c: Context<AppEnv>,
	channel: DiscordChannel,
	embed: DiscordEmbedInput
): Promise<void> {
	try {
		await postAnnouncement(channel, embed);
	} catch (error) {
		if (isDomainError(error) && error.code === DISCORD_UNCLEAR) {
			c.set("keepAnswer", true);
		}
		throw error;
	}
}

const promoResponse = z.object({
	enabled: z.boolean(),
	key: z.enum(SITE_PROMO_KEY_VALUES),
	updatedAt: z.string().nullable(),
});

export const contentRoutes = new Hono<AppEnv>()
	/** GET /api/admin/alerts — PUBLIC: both site alerts (sanitized HTML + raw fields) + `promos` switches. */
	.get(
		"/alerts",
		describe({ summary: "Site alerts (global + home)" }),
		async (c) => {
			cacheFor(c, 30);
			return c.json(await getAlerts());
		}
	)
	/**
	 * PUT /api/admin/alerts/:key — "siteAlerts" (#498), admin+ by default (legacy also let moderators edit
	 * site-wide banners; see docs/staff-roles.md). Empty title/message = hidden.
	 */
	.put(
		"/alerts/:key",
		requireAccess("siteAlerts"),
		idempotent(),
		validate("param", z.object({ key: z.enum(SITE_ALERT_KEY_VALUES) })),
		validate("json", alertInputSchema),
		async (c) => {
			const { key } = c.req.valid("param");
			const { version, ...input } = c.req.valid("json");
			const alert = await updateAlert(key, input, currentUser(c).id, version);
			await logStaffAction(
				actorOf(c),
				`updated the ${key} alert${alert.active ? ` "${alert.title}"` : " (cleared)"}`
			);
			return c.json(alert);
		}
	)
	/**
	 * PUT /api/admin/promos/:key { enabled } — "siteAlerts" too. Turns
	 * a fixed-copy cross-promotion (the Renown card) on or off; it is served
	 * with the public alerts (`promos`).
	 */
	.put(
		"/promos/:key",
		describe({
			response: promoResponse,
			summary: "Turn a cross-promotion on or off",
		}),
		requireAccess("siteAlerts"),
		idempotent(),
		validate("param", z.object({ key: z.enum(SITE_PROMO_KEY_VALUES) })),
		validate("json", promoInputSchema),
		async (c) => {
			const { key } = c.req.valid("param");
			const { enabled } = c.req.valid("json");
			const { previous, promo } = await setPromo(
				key,
				enabled,
				currentUser(c).id
			);
			await logStaffAction(
				actorOf(c),
				`turned the ${key} promo ${enabled ? "on" : "off"} (was ${previous ? "on" : "off"})`
			);
			return c.json(promo);
		}
	)
	/** POST /api/admin/preview { markdown } → { html } (legacy preview_format.php for staff editors). */
	.post(
		"/preview",
		requireRole("mod"),
		rateLimit({
			key: "admin.preview",
			max: 120,
			store: "memory",
			windowMs: 60_000,
		}),
		validate("json", z.object({ markdown: z.string().max(10_000) })),
		(c) => c.json({ html: renderMarkdown(c.req.valid("json").markdown) })
	)
	/** GET /api/admin/discord/channels — "discord" (#498), mod+ by default. */
	.get(
		"/discord/channels",
		describe({
			response: z.object({
				channels: z.array(
					z.object({
						configured: z.boolean(),
						key: z.string(),
						label: z.string(),
					})
				),
				defaultColor: z.string(),
			}),
			summary: "Discord announcement channels and whether each is set up",
		}),
		requireAccess("discord"),
		(c) =>
			c.json({ channels: listChannels(), defaultColor: DEFAULT_DISCORD_COLOR })
	)
	/** POST /api/admin/discord/announce { channel, title, message, url?, thumbnail?, color } — "discord". */
	.post(
		"/discord/announce",
		describe({
			response: okResponse,
			summary: "Post a staff announcement embed to a Discord channel",
		}),
		requireAccess("discord"),
		rateLimit({ key: "admin.discord", max: 10, windowMs: 10 * 60_000 }),
		idempotent(),
		validate("json", discordAnnounceSchema),
		async (c) => {
			const { channel, ...embed } = c.req.valid("json");
			await announce(c, channel, {
				...embed,
				thumbnail: embed.thumbnail || undefined,
				url: embed.url || undefined,
			});
			const action = `posted "${embed.title}" to Discord #${channel}`;
			try {
				await logStaffAction(actorOf(c), action);
			} catch (error) {
				// The post is out: an error here would make staff post it twice.
				c.get("log")?.error(error as Error, {
					action: "staff.audit_failed",
					staff: { action },
				});
			}
			return c.json({ ok: true });
		}
	)
	/**
	 * POST /api/admin/discord/updates { title, message, thumbnail?, color }
	 * Server-to-server (game servers / bots): `Authorization: Bearer $DISCORD_API_KEY`.
	 * Posts to #updates (legacy discord_api.php with a GET key).
	 */
	.post(
		"/discord/updates",
		describe({
			description:
				"Server-to-server: `Authorization: Bearer $DISCORD_API_KEY`. An optional `Idempotency-Key` makes retries safe.",
			response: okResponse,
			summary: "Post an update embed to Discord #updates",
		}),
		documentAuth({ role: "discord-api", schemes: ["bearer"] }),
		rateLimit({
			by: "ip",
			key: "admin.discord-api",
			max: 30,
			windowMs: 60_000,
		}),
		async (c, next) => {
			const header = c.req.header("authorization") ?? "";
			const token = header.startsWith("Bearer ") ? header.slice(7) : "";
			const key = ENV.DISCORD_API_KEY ?? "";
			if (!(key.length >= 32 && token && safeEqual(token, key))) {
				throw unauthorized("Invalid API key");
			}
			await next();
		},
		idempotent({ required: false, subject: () => "discord-api" }),
		validate("json", discordEmbedSchema.omit({ url: true })),
		async (c) => {
			const body = c.req.valid("json");
			await announce(c, "updates", {
				...body,
				thumbnail: body.thumbnail || undefined,
			});
			return c.json({ ok: true });
		}
	);
