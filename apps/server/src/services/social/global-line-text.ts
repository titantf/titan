// Writes an all-server chat line (#1714) as `sm_ga_chat` takes it: each player
// with the name style of their chat (../chat/mention-look.ts), each item in
// its rarity colour, the words between them in white. Colours are {tags}, which
// titan-server/broadcast.sp turns into chat colours.
//
// A chat line holds 252 bytes. When all of it does not fit, the item list gets
// shorter first, then the names lose their tags, icons and paint.
import { plainText } from "@hype/contracts/colour-codes";
import { byteLength } from "@hype/contracts/name-tags";

import { logEvent } from "../../lib/request-log";
import { rconStrip } from "../casino/common";
import {
	CHAT_LINE_BYTES,
	drawName,
	type MentionLook,
	NAME_LEVELS,
	type NameLevel,
} from "../chat/mention-draw";
import { mentionLooks } from "../chat/mention-look";
import {
	ITEMS_SHOWN,
	type LinePart,
	type LinePlayer,
	type LineWords,
} from "./global-line-words";

/** The game puts one colour byte in front of the line. */
const LINE_BYTES = CHAT_LINE_BYTES - 1;
const NAME_MAX = 64;
/** What a name keeps when even the bare names do not fit. */
const NAME_MIN = 16;
const ITEM_MAX = 60;

const WHITE = "FFFFFF";
const white = `{#${WHITE}}`;

/** The colour codes drawName writes: 7 and RRGGBB, or 8 and RRGGBBAA. */
const CODES_RE =
	// biome-ignore lint/suspicious/noControlCharactersInRegex: the colour codes of TF2 chat
	/(\u0007[0-9A-F]{6}|\u0008[0-9A-F]{8})/u;
const TAG_RE = /\{#([0-9A-F]+)\}/gu;

const cut = (text: string, max: number) => [...text].slice(0, max).join("");

const cleanName = (name: string, max = NAME_MAX) =>
	cut(rconStrip(plainText(name)).trim(), max).trim() || "Someone";

/** A name as drawName wrote it, with {tags} for its colour codes. */
const tagged = (drawn: string) =>
	drawn
		.split(CODES_RE)
		.map((piece, index) =>
			index % 2 === 1 ? `{#${piece.slice(1)}}` : rconStrip(piece)
		)
		.join("");

/** Bytes of the line in chat: a colour is its digits and one more. */
const chatBytes = (line: string) =>
	byteLength(line.replace(TAG_RE, (_tag, hex: string) => `#${hex}`));

type Looks = ReadonlyMap<string, MentionLook>;

function lookOf({ name, steamId }: LinePlayer, looks: Looks, max: number) {
	const look = looks.get(steamId);
	return look
		? { ...look, name: cleanName(look.name, max) }
		: {
				color: WHITE,
				icons: [],
				name: cleanName(name, max),
				tags: null,
				title: null,
			};
}

interface Fit {
	level: NameLevel;
	nameMax: number;
	shown: number;
}

function write(parts: readonly LinePart[], looks: Looks, fit: Fit): string {
	let line = "";
	let colour = "";
	const add = (tag: string, text: string) => {
		line += tag === colour ? text : `${tag}${text}`;
		colour = tag;
	};
	for (const part of parts) {
		if (typeof part === "string") {
			add(white, rconStrip(part));
		} else if ("player" in part) {
			const name = tagged(
				drawName(lookOf(part.player, looks, fit.nameMax), fit.level)
			);
			if (fit.level === "bare") {
				add(white, name);
			} else {
				line += name;
				colour = "";
			}
		} else {
			add(`{#${part.hex}}`, cut(rconStrip(part.text), ITEM_MAX));
		}
	}
	return line;
}

/** From everything to the least, in the order the line gives things up. */
const FITS: readonly Fit[] = [
	...NAME_LEVELS.flatMap((level) =>
		Array.from({ length: ITEMS_SHOWN }, (_, less) => ({
			level,
			nameMax: NAME_MAX,
			shown: ITEMS_SHOWN - less,
		}))
	),
	{ level: "bare", nameMax: NAME_MIN, shown: 1 },
];

/** The line in chat, and its plain text for the middle of the screen. */
export function globalLineText(
	words: LineWords,
	looks: Looks = new Map()
): { center: string; chat: string } {
	let chat = "";
	for (const fit of FITS) {
		chat = write(words(fit.shown), looks, fit);
		if (chatBytes(chat) <= LINE_BYTES) {
			break;
		}
	}
	const center = words(ITEMS_SHOWN)
		.map((part) => {
			if (typeof part === "string") {
				return rconStrip(part);
			}
			return "player" in part
				? lookOf(part.player, looks, NAME_MAX).name
				: rconStrip(part.text);
		})
		.join("");
	return { center, chat };
}

/**
 * How the players of a line look in chat. A failed read gives no looks: the
 * line then goes out with plain names.
 */
export async function lineLooks(words: LineWords): Promise<Looks> {
	const steamIds = words(ITEMS_SHOWN).flatMap((part) =>
		typeof part === "object" && "player" in part && part.player.steamId
			? [part.player.steamId]
			: []
	);
	try {
		return await mentionLooks(steamIds);
	} catch (error) {
		logEvent("warn", { action: "social.global_line_looks_failed" }, error);
		return new Map();
	}
}
