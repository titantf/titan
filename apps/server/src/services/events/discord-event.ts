// Reads a Discord event so the event form can fill itself in (#1148). Two
// links work: an invite with the event on it ("Copy Event Link" in Discord,
// https://discord.gg/<code>?event=<id>), which Discord answers for any server
// and without a token, and https://discord.com/events/<server>/<id>, which only
// a bot in that server may read, so that one is for the community's own server.
import { isoDateTimeSchema } from "@hype/contracts/dates";
import type { DiscordEventValues } from "@hype/contracts/events";
import { z } from "zod";

import { type BanSyncConfig, banSyncConfig } from "../discord-bans/rest";
import { DISCORD_API, type FetchLike } from "../discord-feeds/bot";
import { EventError } from "./access";
import { SERVER_ADDRESS_RE } from "./validation";

const TIMEOUT_MS = 10_000;
const DISCORD_HOST_RE = /^(?:(?:www|ptb|canary)\.)?discord(?:app)?\.com$/;
const INVITE_HOST_RE = /^(?:www\.)?discord\.gg$/;
const SCHEME_RE = /^https?:\/\//i;
const INVITE_CODE_RE = /^[\w-]{2,64}$/;
const SNOWFLAKE_RE = /^\d{17,20}$/;
const PORT_RE = /:\d{1,5}$/;
/** What players put before an address: "connect 1.2.3.4:27015". */
const CONNECT_RE = /^(?:steam:\/\/connect\/|connect\s+)/i;
const EMOJI_RE = /<a?(:\w+:)\d+>/g;
const MENTION_RE = /<(?:@[!&]?|#)\d+>/g;
const TIMESTAMP_RE = /<t:(\d{1,11})(?::\w)?>/g;

export type DiscordEventLink =
	| { code: string; eventId: string; kind: "invite" }
	| { eventId: string; guildId: string; kind: "server" };

/** The parts of a pasted Discord event link, or null when it is not one. */
export function parseDiscordEventLink(text: string): DiscordEventLink | null {
	const pasted = text.trim();
	let url: URL;
	try {
		url = new URL(SCHEME_RE.test(pasted) ? pasted : `https://${pasted}`);
	} catch {
		return null;
	}
	const path = url.pathname.split("/").filter(Boolean);
	const onSite = DISCORD_HOST_RE.test(url.hostname);
	if (onSite && path[0] === "events") {
		const [, guildId = "", eventId = ""] = path;
		return SNOWFLAKE_RE.test(guildId) && SNOWFLAKE_RE.test(eventId)
			? { eventId, guildId, kind: "server" }
			: null;
	}
	let code = "";
	if (INVITE_HOST_RE.test(url.hostname)) {
		code = path[0] ?? "";
	} else if (onSite && path[0] === "invite") {
		code = path[1] ?? "";
	}
	const eventId = url.searchParams.get("event") ?? "";
	return INVITE_CODE_RE.test(code) && SNOWFLAKE_RE.test(eventId)
		? { code, eventId, kind: "invite" }
		: null;
}

const discordEventSchema = z.object({
	description: z.string().nullish(),
	entity_metadata: z.object({ location: z.string().nullish() }).nullish(),
	id: z.string().regex(SNOWFLAKE_RE),
	image: z.string().regex(/^\w+$/).nullish().catch(null),
	name: z.string(),
	scheduled_end_time: isoDateTimeSchema.nullish(),
	scheduled_start_time: isoDateTimeSchema,
});
type DiscordEvent = z.infer<typeof discordEventSchema>;

const UTC_TIME = new Intl.DateTimeFormat("en-GB", {
	dateStyle: "medium",
	timeStyle: "short",
	timeZone: "UTC",
});

/** Discord's own codes as plain text; its Markdown works here as it is. */
const plainText = (text: string) =>
	text
		.replace(EMOJI_RE, "$1")
		.replace(MENTION_RE, "")
		.replace(
			TIMESTAMP_RE,
			(_, seconds: string) =>
				`${UTC_TIME.format(new Date(Number(seconds) * 1000))} UTC`
		)
		.trim();

/** Where it happens: a page, a game server, or a place to name in the details. */
function placeOf(location: string) {
	const place = location.trim();
	if (SCHEME_RE.test(place) && URL.canParse(place)) {
		return { link: place, note: "", serverIp: "" };
	}
	const address = place.replace(CONNECT_RE, "");
	if (PORT_RE.test(address) && SERVER_ADDRESS_RE.test(address)) {
		return { link: "", note: "", serverIp: address };
	}
	return { link: "", note: place && `Where: ${place}`, serverIp: "" };
}

/** The Discord event as values of the event form. */
export function discordEventValues(
	event: DiscordEvent,
	eventLink: string
): DiscordEventValues {
	const place = placeOf(event.entity_metadata?.location ?? "");
	return {
		banner: event.image
			? `https://cdn.discordapp.com/guild-events/${event.id}/${event.image}.png?size=1024`
			: "",
		description: [plainText(event.description ?? ""), place.note]
			.filter(Boolean)
			.join("\n\n"),
		endAt: event.scheduled_end_time?.toISOString() ?? null,
		link: place.link || eventLink,
		serverIp: place.serverIp,
		startAt: event.scheduled_start_time.toISOString(),
		title: event.name.trim(),
	};
}

const notFound = () =>
	new EventError(
		"NOT_FOUND",
		"Discord has no such event. It may be over, or the link has expired."
	);
const unavailable = () =>
	new EventError(
		"UNAVAILABLE",
		"Discord did not answer. Try again in a minute."
	);

/** GET on Discord's API: the JSON, or the error to show the player. */
async function ask(
	path: string,
	token: string | null,
	fetchImpl: FetchLike
): Promise<unknown> {
	const headers: Record<string, string> = {
		"user-agent": "DiscordBot (https://titan.tf, 1.0)",
	};
	if (token) {
		headers.authorization = `Bot ${token}`;
	}
	const res = await fetchImpl(`${DISCORD_API}${path}`, {
		headers,
		method: "GET",
		signal: AbortSignal.timeout(TIMEOUT_MS),
	}).catch(() => null);
	if (res?.status === 404 || res?.status === 403) {
		throw notFound();
	}
	if (!res?.ok) {
		throw unavailable();
	}
	return await res.json().catch(() => null);
}

/** Reads the event behind a pasted Discord link, as values of the event form. */
export async function readDiscordEvent(
	text: string,
	{
		config = banSyncConfig(),
		fetchImpl = fetch,
	}: { config?: BanSyncConfig | null; fetchImpl?: FetchLike } = {}
): Promise<DiscordEventValues> {
	const link = parseDiscordEventLink(text);
	if (!link) {
		throw new EventError(
			"INVALID_LINK",
			"That is not a Discord event link. In Discord, open the event's menu and choose Copy Event Link."
		);
	}
	let found: unknown;
	let address: string;
	if (link.kind === "invite") {
		const query = new URLSearchParams({
			guild_scheduled_event_id: link.eventId,
		});
		const invite = (await ask(
			`/invites/${link.code}?${query}`,
			null,
			fetchImpl
		)) as { guild_scheduled_event?: unknown } | null;
		found = invite?.guild_scheduled_event;
		address = `https://discord.gg/${link.code}?event=${link.eventId}`;
	} else {
		if (!config || config.guildId !== link.guildId) {
			throw new EventError(
				"INVALID_LINK",
				"Titan cannot read events of that Discord server from this link. Use an invite link to the event: https://discord.gg/...?event=..."
			);
		}
		found = await ask(
			`/guilds/${link.guildId}/scheduled-events/${link.eventId}`,
			config.token,
			fetchImpl
		);
		address = `https://discord.com/events/${link.guildId}/${link.eventId}`;
	}
	if (!found) {
		throw notFound();
	}
	const event = discordEventSchema.safeParse(found);
	if (!event.success) {
		throw unavailable();
	}
	return discordEventValues(event.data, address);
}
