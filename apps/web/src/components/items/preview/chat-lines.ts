// The lines of a chat item's preview, as titan-chat prints them
// (titan-chat/format.sp, nametags.sp, item-messages.sp): the viewer's own
// name in the team or dye colour, the tag on the side it is made for, the
// divider in place of " : ", and join, team and leave messages with the name
// in its own colour inside the item's colour. Only the viewer is in the box:
// no made-up players. Pure (no React), tested in chat-lines.test.ts.
import { firstColour } from "@hype/contracts/colour-codes";
import { starTag } from "@hype/contracts/item-effects";
import type { ItemPaint } from "@hype/contracts/item-paint";
import {
	isBackMade,
	parseNameDye,
	runsOfTag,
	tagFromItem,
} from "@hype/contracts/name-tags";
import { parseTitleGradient } from "@hype/contracts/title-gradient";

import { effectItemOf, type ParsedEffectItem } from "../effect-art";

/** titan-chat's team colours (globals.sp C_TEAM_RED, C_TEAM_BLU). */
export const TEAM_RED = "#B8383B";
export const TEAM_BLU = "#5885A2";
/** titan-chat prints the " : " and the message in white (format.sp C_WHITE). */
export const CHAT_WHITE = "#FFFFFF";

const HEX6 = /^#?([0-9a-f]{6})$/i;
const PLACEHOLDER = /(\{name\}|\{team\})/;
const MESSAGE = "gg";
/** What a blank item says until its owner writes the text. */
const BLANK_TEXT = "Your text";

const NAME_TAG_TYPES = new Set([
	"Name Tag",
	"Limited Name Tag",
	"Signature Name Tag",
]);

const EFFECT_CHAT_TYPES = new Set([
	"Prefix Divider",
	"Dead Tag",
	"Spectator Tag",
	"Join Message",
	"Join Team Message",
	"Leave Message",
]);

export interface ChatItem {
	function?: string | null;
	name: string;
	/** The paint on this copy of a name tag (#1357). */
	paint?: ItemPaint | null;
	type?: string | null;
}

/** Words in one look: a CSS colour, or a gradient spec (./title-gradient). */
export interface ChatRun {
	color: string;
	gradient?: string;
	text: string;
}

export interface ChatScene {
	/** The lines of the box, each a list of runs in reading order. */
	lines: ChatRun[][];
	/** Where it shows, one short line. */
	note: string;
}

/** The colour of a chat line's part, as CSS. */
const run = (color: string, text: string): ChatRun => ({ color, text });

/** The words of a name tag, in its own colours, or in the copy's paint. */
function tagRuns(item: ChatItem): ChatRun[] {
	const spec = item.paint?.spec ?? (item.function ?? "").trim();
	const tag = tagFromItem({ function: spec, name: item.name });
	if (!tag.text) {
		return [];
	}
	if (parseTitleGradient(spec)) {
		return [{ color: CHAT_WHITE, gradient: spec, text: tag.text }];
	}
	return runsOfTag(tag).map((part) =>
		run(part.color ? `#${part.color}` : CHAT_WHITE, part.text)
	);
}

/** Whether an item shows in game chat (and so gets the chat box preview). */
export function isChatItem(item: ChatItem): boolean {
	const type = (item.type ?? "").trim();
	const fn = (item.function ?? "").trim();
	if (type === "Chat Dye") {
		return HEX6.test(fn);
	}
	if (type === "Name Dye") {
		return parseNameDye(fn) !== null;
	}
	if (NAME_TAG_TYPES.has(type)) {
		const coloured =
			HEX6.test(fn) ||
			parseTitleGradient(item.paint?.spec ?? fn) !== null ||
			firstColour(item.name) !== "";
		return coloured && tagRuns(item).length > 0;
	}
	return EFFECT_CHAT_TYPES.has(type) && effectItemOf({ fn, type }) !== null;
}

/** A chat line on each team, for items worn on both. */
const onBothTeams = (line: (team: string) => ChatRun[]): ChatRun[][] => [
	line(TEAM_RED),
	line(TEAM_BLU),
];

function tagScene(item: ChatItem, name: string): ChatScene {
	const tag = tagRuns(item);
	// A "*" in the item's name: made to read after the name ("*is AFK").
	const after = isBackMade(item.name);
	return {
		lines: onBothTeams((team) => [
			...(after
				? [run(team, name), run(CHAT_WHITE, " "), ...tag]
				: [...tag, run(CHAT_WHITE, " "), run(team, name)]),
			run(CHAT_WHITE, ` : ${MESSAGE}`),
		]),
		note: after
			? "Your tag after your name."
			: "Your tag in front of your name.",
	};
}

/** "{name} joined {team}": the name in `nameColor`, the rest in the item's. */
function messageLine(
	effect: ParsedEffectItem,
	name: string,
	nameColor: string
): ChatRun[] {
	return (effect.text || BLANK_TEXT)
		.split(PLACEHOLDER)
		.filter((part) => part !== "")
		.map((part) => {
			if (part === "{name}") {
				return run(nameColor, name);
			}
			return run(effect.color, part === "{team}" ? "BLU" : part);
		});
}

function effectScene(effect: ParsedEffectItem, name: string): ChatScene {
	const shown = run(effect.color, effect.text || BLANK_TEXT);
	const note = effect.spec.where;
	switch (effect.spec.type) {
		case "Prefix Divider":
			return {
				lines: onBothTeams((team) => [
					run(team, name),
					{ ...shown, text: ` ${shown.text} ` },
					run(CHAT_WHITE, MESSAGE),
				]),
				note,
			};
		case "Dead Tag":
			return {
				lines: onBothTeams((team) => [
					{ ...shown, text: `${starTag(shown.text, "*DEAD*")} ` },
					run(team, name),
					run(CHAT_WHITE, ` : ${MESSAGE}`),
				]),
				note,
			};
		case "Spectator Tag":
			// A spectator is on no team: the name is white.
			return {
				lines: [
					[
						{ ...shown, text: `${starTag(shown.text, "*SPEC*")} ` },
						run(CHAT_WHITE, `${name} : ${MESSAGE}`),
					],
				],
				note,
			};
		case "Leave Message":
			return { lines: [messageLine(effect, name, TEAM_RED)], note };
		default:
			// Join and Join Team Messages: the player is on no team yet.
			return { lines: [messageLine(effect, name, CHAT_WHITE)], note };
	}
}

/**
 * What the chat box shows for this item with `name` wearing it, or null when
 * the item does not show in chat.
 */
export function chatScene(item: ChatItem, name: string): ChatScene | null {
	if (!isChatItem(item)) {
		return null;
	}
	const type = (item.type ?? "").trim();
	const fn = (item.function ?? "").trim();
	if (type === "Chat Dye") {
		const dye = `#${fn.replace("#", "")}`;
		return {
			lines: onBothTeams((team) => [
				run(team, name),
				run(CHAT_WHITE, " : "),
				run(dye, "Good game, well played!"),
			]),
			note: "Your messages in this colour.",
		};
	}
	const dye = type === "Name Dye" ? parseNameDye(fn) : null;
	if (dye) {
		return {
			lines: [
				[run(`#${dye.red}`, name), run(CHAT_WHITE, " : on RED")],
				[run(`#${dye.blu}`, name), run(CHAT_WHITE, " : on BLU")],
			],
			note: "Your name on each team.",
		};
	}
	if (NAME_TAG_TYPES.has(type)) {
		return tagScene(item, name);
	}
	const effect = effectItemOf({ fn, type });
	return effect ? effectScene(effect, name) : null;
}
