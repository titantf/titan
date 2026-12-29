// A website line in game chat, drawn as titan-chat draws what the same player
// types in game (Say_Broadcast, titantf/titan#1723): their chat prefix, their
// name with tags, icons and paint (mention-look.ts), their divider, then the
// message in their Chat Paint. All of it is what they have saved right now, so
// it also works for a player who is on no server. The message itself has its
// colour codes taken out before it comes here. A line written in Discord by a
// player who shows in chat is drawn the same way (titantf/titan#2003).
//
// Two choices need the server the player is on, and show here without it: the
// Speed Dodgeball rating and the server owner's sponsor name.
import { randomInt } from "node:crypto";

import {
	CHAT_DEFAULT,
	hexOf,
	type PrefixFacts,
	paintPrefix,
	prefixRuns,
	type Run,
	WHITE,
} from "@hype/contracts/chat-prefix-look";
import { parseEffectFunction } from "@hype/contracts/item-effect-functions";
import { itemEffectByKey } from "@hype/contracts/item-effects";
import { byteLength } from "@hype/contracts/name-tags";
import {
	CHAT_PREFIXES,
	type ChatPrefixNeed,
} from "@hype/contracts/player-setting-types";
import { GamePlayerSocialModel } from "@hype/db";

import { logEvent } from "../../lib/request-log";
import { chatPrefixTexts } from "../core/chat-prefixes";
import { mayUse } from "../core/player-setting-options";
import { chatPrefixOf } from "../core/player-settings";
import { isPlus } from "../core/settings";
import { isPlusActive } from "../core/user-cards";
import type { GameProfile } from "../game/core/types";
import { cachedRank } from "../game/players-chat/section";
import { countryCode, countryName } from "../stats/countries";
import { countryCode3 } from "../stats/country-code3";
import {
	CHAT_LINE_BYTES,
	colourCode,
	drawName,
	NAME_LEVELS,
	type NameLevel,
	STYLED_LINE_BYTES,
} from "./mention-draw";
import { type PlayerLook, playerLooks, savedColour } from "./mention-look";
import {
	MENTION_ROOM,
	paintRainbow,
	RAINBOW_CLOSE,
	RAINBOW_OPEN,
	rainbowPart,
	withoutRainbow,
} from "./rainbow";

/** "Random" of CHAT_PREFIXES picks one of 1 to this (titan-chat). */
const RANDOM_MAX = 18;
/** titan-chat Say_Divider without a Prefix Divider. */
const DIVIDER = `${colourCode(WHITE)} : `;
/** A Discord username, quieter than the name before it. */
const USERNAME_COLOR = "9A9A9A";
/** The chat's default colour (CHAT_DEFAULT as a code). */
const DEFAULT_CODE = "\u0001";
// biome-ignore lint/suspicious/noControlCharactersInRegex: the colour codes of TF2 chat
const CODE_RE = /\u0007[0-9A-F]{6}|\u0008[0-9A-F]{8}|\u0001/gu;

/* --------------------------------- prefix ---------------------------------- */

function statsOf(profile: GameProfile): PrefixFacts["stats"] {
	const { stats } = profile;
	return {
		assists: stats?.assists ?? 0,
		deaths: stats?.deaths ?? 0,
		dollars: Math.max(0, Math.floor((profile.credits ?? 0) / 100)),
		gems: profile.gems ?? 0,
		kills: stats?.kills ?? 0,
		robotAssists: stats?.robotAssists ?? 0,
		robotDeaths: stats?.robotDeaths ?? 0,
		robotKills: stats?.robotKills ?? 0,
		roundsWon: stats?.roundsWon ?? 0,
		xp: profile.score ?? 0,
	};
}

/** The ready text of an earned prefix (#814), "" when they have none. */
async function ownText(
	profile: GameProfile,
	need: ChatPrefixNeed | undefined
): Promise<Run> {
	if (!need) {
		return { color: WHITE, text: "" };
	}
	const { steamId, userId } = profile;
	const { color, text } = (
		await chatPrefixTexts({ steamId, userId: userId ?? null })
	)[need];
	return { color: hexOf(color) ?? WHITE, text };
}

/** What the player's chosen prefix shows; only what it needs is read. */
async function prefixOf(player: PlayerLook): Promise<Run[]> {
	const { card, contributor, profile, staffIcon } = player;
	if (!profile) {
		return [];
	}
	const chosen = chatPrefixOf(profile);
	const prefix = chosen === 0 ? randomInt(1, RANDOM_MAX + 1) : chosen;
	const option = (value: number) =>
		CHAT_PREFIXES.find((row) => row.value === value);
	const { steamId } = profile;
	const [rank, social, own] = await Promise.all([
		prefix === 4 || prefix === 5 ? cachedRank(steamId) : null,
		prefix === 19 || prefix === 20
			? GamePlayerSocialModel.findOne({ steamId }, { creator: 1 }).lean<{
					creator?: { twitch?: string; youtube?: string };
				}>()
			: null,
		ownText(profile, option(prefix)?.needs),
	]);
	// Staff count as Titan+ here, as in game and on the settings page.
	const plus = isPlus(profile, card.roleRaw);
	const viewer = { plus, role: card.roleRaw };
	const runs = prefixRuns(prefix, {
		facts: {
			contributor,
			country: {
				code2: countryCode(profile.country) ?? "",
				code3: countryCode3(profile.country),
				name: countryName(profile.country),
			},
			mayShow: (value) => mayUse(option(value)?.access, viewer),
			own,
			rank: { global: rank?.global ?? 0, national: rank?.national ?? 0 },
			short: profile.gameSettings?.shortChatPrefix === true,
			staffIcon,
			stats: statsOf(profile),
			twitch: Boolean(social?.creator?.twitch),
			youtube: Boolean(social?.creator?.youtube),
		},
		level: card.level,
		plus,
	});
	// The prefix colour is a Titan+ perk: a lapsed one keeps it stored.
	const paint = isPlusActive(card.plusUntil)
		? savedColour(profile.chatPrefixColor)
		: null;
	return paintPrefix(prefix, runs ?? [], paint);
}

/* ---------------------------------- line ----------------------------------- */

/** Between name and message: the worn Prefix Divider, else " : ". */
function dividerOf({ slots }: PlayerLook): string {
	const spec = itemEffectByKey("prefixdivider");
	const worn = slots.prefixdivider?.function;
	const parsed = spec && worn ? parseEffectFunction(spec, worn) : null;
	return parsed?.ok && parsed.value.text
		? ` ${colourCode(parsed.value.color)}${parsed.value.text}${DEFAULT_CODE} `
		: DIVIDER;
}

/** Without the codes that change nothing: every byte counts in a chat line. */
function tidy(styled: string): string {
	let last = DEFAULT_CODE;
	return styled.replace(CODE_RE, (code) => {
		if (code === last) {
			return "";
		}
		last = code;
		return code;
	});
}

/** The rainbow parts they have switched on (#168); none once Titan+ has ended. */
function rainbowOf({ card, profile }: PlayerLook) {
	const on = (saved: boolean | null | undefined) =>
		saved === true && isPlusActive(card.plusUntil);
	return {
		message: on(profile?.chatRainbowMessage),
		name: on(profile?.chatRainbowName),
		title: on(profile?.chatRainbowTag),
	};
}

/** A line as the game draws it for this player. Exported for its test. */
export function drawSenderLine(
	player: PlayerLook,
	prefix: readonly Run[],
	{ before, message }: { before: number; message: string }
): string {
	const front = prefix
		.map(({ color, text }) =>
			color === CHAT_DEFAULT
				? `${DEFAULT_CODE}${text}`
				: `${colourCode(color)}${text}`
		)
		.join("");
	const rainbow = rainbowOf(player);
	// The message as a rainbow part: its plain colour code belongs inside.
	const open = rainbow.message ? RAINBOW_OPEN : "";
	const close = rainbow.message ? RAINBOW_CLOSE : "";
	const chat = `${dividerOf(player)}${open}${colourCode(
		hexOf(player.slots.chatdye?.function) ?? WHITE
	)}`;
	const said = withoutRainbow(message);
	const draw = (level: NameLevel) => {
		const name = drawName(player.look, level, (part, text) =>
			rainbow[part] ? rainbowPart(text) : text
		);
		const head =
			level === "full" || level === "icons"
				? `${front}${name}`
				: `${level === "bare" ? colourCode(WHITE) : ""}${name}`;
		return `${tidy(`${head}${chat}`)}${said}${close}`;
	};
	const lines = NAME_LEVELS.map(draw);
	const bytesOf = (line: string) => byteLength(withoutRainbow(line));
	const best =
		// The best look with which the whole line fits in one, as for a mention.
		lines.find((line) => before + bytesOf(line) <= CHAT_LINE_BYTES) ??
		// It takes two lines anyway: the paint stays while the game can hold it.
		[draw("paint")].find((line) => bytesOf(line) <= STYLED_LINE_BYTES) ??
		draw("bare");
	// The rainbow takes the room that is left, less that of a mentioned name.
	return paintRainbow(best, before + (said.includes("@") ? MENTION_ROOM : 0));
}

/**
 * The line of a website message in the look of who sent it. `before` is the
 * bytes the game puts in front of it. "" (the plain look) for a sender without
 * a profile and after a failed read: the line matters more than its colours.
 */
export async function senderLine(
	steamId: string,
	line: { before: number; message: string }
): Promise<string> {
	try {
		const player = (await playerLooks([steamId])).get(steamId);
		return player ? drawSenderLine(player, await prefixOf(player), line) : "";
	} catch (error) {
		logEvent("warn", { action: "chat.sender_look_failed" }, error);
		return "";
	}
}

/**
 * The line of somebody who shows under their Discord name, with their username
 * beside it (titantf/titan#2003). "" (the plain look) without a username, and
 * when the message needs the room.
 */
export function discordLine(line: {
	message: string;
	name: string;
	username?: string | null;
}): string {
	if (!line.username) {
		return "";
	}
	const drawn = `${colourCode(WHITE)}${line.name} ${colourCode(USERNAME_COLOR)}@${line.username}${DIVIDER}${line.message}`;
	return byteLength(drawn) <= STYLED_LINE_BYTES ? drawn : "";
}
