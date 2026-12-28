// What the Titan plugins print, as coloured runs for the website previews.
// Each builder ports one plugin function, named beside it, so the preview
// shows the same text and colours as the game:
// - chat: titan-chat/format.sp (Format_Name) and say.sp (Say_Broadcast,
//   Say_Divider). The prefix comes from @hype/contracts/chat-prefix-look, which
//   the API draws website lines in game with. Join messages:
//   titan-chat/item-messages.sp (ItemMessages_Print).
//   Rainbow colours: titan-chat/rainbow-pure.sp, a short line in full.
// - target HUD: titan-hud/target.sp, ranks from titan-hud/globals.sp.
// - level HUD: titan-hud/level.sp (Level_Draw) and pure.sp.
// - fake item: titan-plus/fakeitem.sp.
import {
	CHAT_DEFAULT,
	hexOf,
	PLUS_PINK,
	paintPrefix,
	prefixRuns,
	type Run,
	WHITE,
} from "@hype/contracts/chat-prefix-look";
import { rainbowRuns } from "@hype/contracts/chat-rainbow";
import { tierOfXp } from "@hype/contracts/level-tiers";
import { PLUS_HEART } from "@hype/contracts/role-marks";

export type Team = "blu" | "red";

/** titan-chat C_TEAM_RED and C_TEAM_BLU. */
export const TEAM_COLOR: Record<Team, string> = {
	blu: "#5885A2",
	red: "#B8383B",
};

/** Titan_FormatNumber: 12345 -> "12,345". */
export function formatNumber(value: number): string {
	const whole = Math.trunc(value);
	const digits = String(Math.abs(whole)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
	return whole < 0 ? `-${digits}` : digits;
}

/** The chat prefix choices a preview can show without live game stats. */
export const SHOWN_PREFIXES = new Set([-1, 1, 2, 21]);

export interface ChatPlayer {
	/** Titan+ custom tag (customTitle), shown without brackets. */
	customTag?: string;
	/** Its colour (customTitleColor); white when unset. */
	customTagColor?: string;
	level: number;
	name: string;
	plus: boolean;
	/** The chatPrefix setting. */
	prefix: number;
	/** The Titan+ colour of the prefix (chatPrefixColor); its own when unset. */
	prefixColor?: string;
	/** Titan+ rainbow colours (chatRainbowMessage, Name and Tag, #168). */
	rainbowMessage?: boolean;
	rainbowName?: boolean;
	rainbowTag?: boolean;
	team: Team;
}

/** `run` as it is, or letter by letter in rainbow colours for a Titan+ player. */
const rainbowOr = (player: ChatPlayer, on: boolean | undefined, run: Run) =>
	player.plus && on ? rainbowRuns(run.text) : [run];

function paintedPrefix(player: ChatPlayer): Run[] {
	const runs = prefixRuns(player.prefix, player) ?? [];
	const color = player.plus ? hexOf(player.prefixColor) : null;
	return paintPrefix(player.prefix, runs, color);
}

/**
 * Format_ChatName: prefix, then Format_Name's symbols (the Titan+ heart and
 * the custom tag) and the name in its team colour. The website name colour
 * is not used in game.
 */
export function chatNameRuns(player: ChatPlayer): Run[] {
	const runs = [...paintedPrefix(player)];
	if (player.plus) {
		runs.push({ color: PLUS_PINK, text: PLUS_HEART });
	}
	const tag = (player.customTag ?? "").trim();
	if (tag) {
		runs.push(
			...rainbowOr(player, player.rainbowTag, {
				color: hexOf(player.customTagColor) ?? WHITE,
				text: `${tag} `,
			})
		);
	}
	runs.push(
		...rainbowOr(player, player.rainbowName, {
			color: TEAM_COLOR[player.team],
			text: player.name,
		})
	);
	return runs;
}

/** Say_Broadcast: name, the " : " divider, then the message in white. */
export function sayLineRuns(player: ChatPlayer, message: string): Run[] {
	return [
		...chatNameRuns(player),
		{ color: WHITE, text: " : " },
		...rainbowOr(player, player.rainbowMessage, {
			color: WHITE,
			text: message,
		}),
	];
}

/** CustomTag_Format: what a team has not set is the shared title and colour. */
export const teamTag = (
	shared: { color: string; tag: string },
	own: { color: string; tag: string }
) => ({
	customTag: own.tag.trim() || shared.tag,
	customTagColor: own.color || shared.color,
});

/**
 * ItemMessages_Print for the Titan+ join message: the name as chat shows it
 * where the text says {name}, the rest in white. A player who joins is on no
 * team yet, so the name is white too. Rainbow colours (#168) are for what a
 * player says, not for this line. Empty without a {name}.
 */
export function joinMessageRuns(player: ChatPlayer, message: string): Run[] {
	const [first = "", ...rest] = message.trim().split("{name}");
	if (rest.length === 0) {
		return [];
	}
	const name = chatNameRuns({
		...player,
		prefix: -1,
		rainbowName: false,
		rainbowTag: false,
	}).map((run, index, all) =>
		index === all.length - 1 ? { ...run, color: WHITE } : run
	);
	return [
		{ color: WHITE, text: first },
		...rest.flatMap((text) => [...name, { color: WHITE, text }]),
	].filter(({ text }) => text !== "");
}

/** Hud_FormatRanks for a player whose only rank is known from Titan+. */
export function hudRanks(plus: boolean): string {
	return plus ? "Titan+" : "Titan";
}

/** The Titan+ HUD colour, or white without Titan+ or a colour. */
export function hudColor(plus: boolean, color: string | null | undefined) {
	return (plus && hexOf(color)) || WHITE;
}

/** target-pure.sp TARGET_GREY (215): a little quieter than white. */
const TARGET_GREY = "#D7D7D7";

/** target.sp: the Titan+ HUD colour, or grey without Titan+ or a colour. */
export function targetHudColor(
	plus: boolean,
	color: string | null | undefined
) {
	return (plus && hexOf(color)) || TARGET_GREY;
}

/**
 * target.sp: what a teammate sees when aiming at you, in your Target HUD
 * colour. After the level stands the HUD status you picked (#372), else your
 * worn title. The empty badge and AFK lines are left out.
 */
export function targetHudLines(player: {
	/** The text after the level, "" for none. */
	hudStatus: string;
	level: number;
	status: string;
}): string[] {
	const lines = [
		`Level ${formatNumber(player.level)} ${player.hudStatus}`.trimEnd(),
	];
	const status = player.status.trim();
	if (status) {
		lines.push(status);
	}
	return lines;
}

/** TitanLevel_Progress: the XP inside the current level and the level span. */
export function progression(score: number): { current: number; span: number } {
	if (score <= 25_000) {
		return { current: score % 1000, span: 1000 };
	}
	const { perLevel, xp } = tierOfXp(score);
	return { current: (score - xp) % perLevel, span: perLevel };
}

/** Level_FormatBar: "<current> " then ten cells, filled up to the part. */
export function levelBar(currentText: string, part: number): string {
	let bar = `${currentText} `;
	for (let i = 0; i < 100; i += 10) {
		bar += i <= part ? "▬" : "  ";
	}
	return bar;
}

/**
 * Level_Draw for the levelHud mode (0 off, 1 level and bar, 2 level and XP,
 * 3 bar, 4 XP, 5 level), with no XP gain and no supercharge showing.
 */
export function levelHudLines(input: {
	level: number;
	mode: number;
	percent: boolean;
	plus: boolean;
	score: number;
}): string[] {
	const { current, span } = progression(Math.max(0, input.score));
	const part = (100 * current) / span;
	const currentText = formatNumber(current);
	const spanText = formatNumber(span);
	const percent = input.percent ? ` (${part.toFixed(1)}%)` : "";
	const head = `Level ${formatNumber(input.level)} ${hudRanks(input.plus)}`;
	const bar = levelBar(currentText, part);
	const line = `${bar} ${spanText}${percent}`;
	switch (input.mode) {
		case 1:
			return [head, line];
		case 2:
			return [head, `${currentText}/${spanText}${percent}`];
		case 3:
			return [line];
		case 4:
			return [`${currentText}/${spanText}${percent}`];
		case 5:
			return [head];
		default:
			return [];
	}
}

/** fakeitem.sp quality colours. */
export const ITEM_QUALITIES = [
	{ color: "#B2B2B2", label: "Normal" },
	{ color: "#FFD700", label: "Unique" },
	{ color: "#476291", label: "Vintage" },
	{ color: "#4D7455", label: "Genuine" },
	{ color: "#CF6A32", label: "Strange" },
	{ color: "#8650AC", label: "Unusual" },
	{ color: "#38F3AB", label: "Haunted" },
	{ color: "#AA0000", label: "Collector's" },
	{ color: "#FAFAFA", label: "Decorated" },
	{ color: "#70B04A", label: "Community" },
	{ color: "#70B04A", label: "Self-Made" },
	{ color: "#A50F79", label: "Valve" },
] as const;

/** fakeitem.sp methods, as printed. */
export const ITEM_METHODS = [
	"has found:",
	"has crafted:",
	"has traded for:",
	"has purchased:",
	"has unboxed:",
	"has received a gift:",
	"has earned:",
	"has been refunded:",
	"has wrapped a gift:",
] as const;

/**
 * fakeitem.sp: "%s%N\x01 %s %s%s": the name in #FF4040 (RED) or #99CCFF
 * (BLU), the method in the default colour, the item in its quality colour.
 */
export function fakeItemRuns(input: {
	item: string;
	method: string;
	name: string;
	qualityColor: string;
	team: Team;
}): Run[] {
	return [
		{ color: input.team === "blu" ? "#99CCFF" : "#FF4040", text: input.name },
		{ color: CHAT_DEFAULT, text: ` ${input.method} ` },
		{ color: input.qualityColor, text: input.item },
	];
}
