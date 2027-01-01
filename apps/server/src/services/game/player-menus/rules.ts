// `!rules` (titantf/titan#1954): the Rules page of the website as text pages.
// That page (apps/web/src/app/(site)/rules/page.tsx) is the only version of the
// rules, and the server can not read it. So its sentences stand here as they
// are, and ./rules.test.ts fails when a section or a word of it changes.
import { balanceBans } from "@hype/contracts/balance/bans";

import { notFound } from "../../../lib/http";
import { liveVersion } from "../../balance/versions";
import type { MenuRow, PlayerMenu } from "./types";

export interface RuleSection {
	/** The anchor on the website, and the page id in the menu. */
	id: string;
	/** One paragraph each. */
	texts: readonly string[];
	title: string;
}

const SITE = "/rules";

export const RULES_INTRO =
	"How to behave on Titan, what the software enforces by itself, and what happens when a rule is broken.";

/** Part of "Game servers" on the website: here it has a row, to find a mode quickly. */
export const GAME_MODES = "game-modes";
/** Its list of weapons is the live one, as on the website. */
const WEAPON_BANS = "machine-attacks-weapons";
const NO_WEAPON_BANS = "No weapon is banned now.";

export const RULES: readonly RuleSection[] = [
	{
		id: "scope",
		texts: [
			"These rules apply on the Titan website and forum, on our game servers, and in our Discord servers and Steam group.",
			"Not knowing a rule does not excuse breaking it. Having Titan+ does not exempt you either.",
		],
		title: "Where the rules apply",
	},
	{
		id: "everywhere",
		texts: [
			"Respect other people. No discrimination, hate speech, threats, harassment, spam or flooding, and nothing illegal.",
			"Light swearing is fine; being a nuisance is not.",
			"No sexual or disturbing content, including in names, avatars, posts and anything else you upload.",
			"Never share private information, yours or anyone else's.",
			"Do not advertise other communities or platforms.",
			"Do not make up rules that do not exist or enforce them on others.",
			"Follow what staff tell you. If a staff member abuses their position, report them with evidence.",
			"Do not use another account to get around a ban. A ban lasts for its full length.",
		],
		title: "Everywhere",
	},
	{
		id: "chat",
		texts: [
			"Chat on Titan has limits that the software applies by itself:",
			"In game, if you keep sending the same line within 10 seconds of the last one, the fourth and fifth repeats are blocked with a warning and the sixth gags you for 20 seconds. A chat line can be up to 255 characters.",
			"On the website, a chat message can be up to 500 characters, and you can send up to 8 messages in 10 seconds.",
			"Moderators can delete chat messages on the website.",
			"On game servers, players can vote to mute someone, and staff can mute or gag players.",
		],
		title: "Chat",
	},
	{
		id: "names",
		texts: [
			"A username can have up to 32 letters and numbers, and no two players can have the same one.",
			"Guild names cannot pretend to be staff or Titan. The site refuses names that contain Titan, Official, Staff, Moderator, Admin or Hype.",
			"Custom item names and descriptions cannot pretend to be from staff or contain links; the site refuses them.",
			"Names, avatars and profile text follow the rules for content under Everywhere.",
		],
		title: "Names and profiles",
	},
	{
		id: "game-servers",
		texts: [
			"Play fair. No cheating, griefing, exploiting bugs or glitches, and no pretending to be someone else. Saying in public that you cheat counts as cheating, even if you do not.",
			"Griefing includes stalling the game on purpose, keeping opponents out of the play area, camping their spawn too much, and trying to lag or crash a server.",
			"Report bugs and glitches as soon as you find them.",
			"Use a microphone that does not disrupt others. Playing music is allowed; loud, distorted audio is not.",
			"Use the call-admin command only when you really need staff. It alerts staff.",
			"Do not abuse votes. A vote kick (20 minutes) needs 60% of players, a vote ban (20 minutes) 80% and a vote mute 60%, and voting needs at least 5 players on the server. Leaving and rejoining does not clear the votes against you.",
			"No sprays showing pornography, hate speech, real gore, death or abuse. Staff can remove sprays and ban players from spraying.",
		],
		title: "Game servers",
	},
	{
		id: GAME_MODES,
		texts: [
			"Some game modes add their own rules:",
			"Deathrun: As the boss, do not kill yourself to skip the round; type !freerun for a free run or clear your queue points before your turn. Do not stall the round, use Engineer buildings to win a minigame, or fake a free run.",
			"Freak Fortress: As the boss, do not kill yourself or farm rage (taking map damage on purpose or pretending to be away). Do not stall or camp out of reach; an Engineer may stay put only with an active sentry. Do not block the boss with teleporters.",
			"Slender Fortress: Do not keep killing yourself on the red team.",
			"Dodgeball: No side shooting, redirecting rockets to other players, stealing rockets aimed at someone else, crossing into the other side, or shooting rockets down out of the map.",
			"Mann vs Machine: Do not stall the game by keeping robots out of the play area.",
			"Machine Attacks: Do not try to kill teammates on elevators or keep robots out of the play area. Some weapons are banned.",
		],
		title: "Game modes",
	},
	{
		id: WEAPON_BANS,
		texts: [
			"Some weapons crash the server or other players when their Machine Attacks upgrades are stacked, so they are banned on Machine Attacks maps. Spawn with one and the server gives you the class's stock weapon instead. In game, type !weaponbans or open !help, This server, Weapons turned off here.",
			"To have a ban added or lifted, suggest it in the weapon balance votes. When players vote for it and staff accept it, it is in the game from the next map change on. The plugin that enforces the list is public in titantf/Machine-Attacks.",
		],
		title: "Machine Attacks banned weapons",
	},
	{
		id: "website",
		texts: [
			"Do not flood the website with posts or the forum with threads.",
			"Do not offer to trade items, credits or gems for real money, gift cards or crypto. The site refuses trade texts that do.",
		],
		title: "Website, forum and trading",
	},
	{
		id: "discord-steam",
		texts: [
			"Follow Discord's Community Guidelines and Terms of Service, and Steam's rules and Subscriber Agreement.",
			"Keep each channel to its topic and read its pinned messages. Use bot commands in the bot channels.",
			"Do not mention people or groups without a reason.",
			"Warn people before posting a loud video. No cursed content and no spamming the same memes.",
			"Channels marked NSFW are only for people aged 18 or older.",
			"Discord and Steam can also act on their own rules, separately from anything we do.",
		],
		title: "Discord and Steam group",
	},
	{
		id: "reporting",
		texts: [
			"Report a player at titan.tf/support/report with their name and Steam identity, your evidence, a description of what happened and any files that show it. You need to be signed in. Staff read each report and answer you there. On a game server, !report sends a bug report.",
		],
		title: "Reporting",
	},
	{
		id: "enforcement",
		texts: [
			"Staff enforce these rules with strikes, bans, mutes and gags. When you break a rule, staff can give you a strike. You are told at once, with the reason and how many you have.",
			"The first and second strike are warnings. Staff can add a timed ban or a mute to them.",
			"The third strike is a permanent ban from the website and every Titan server.",
			"Strikes do not expire; they count until staff take them back. One incident gives you one strike at most.",
			"Cheating, raiding our Discord server and spam floods are a permanent ban at once, without strikes.",
			"When you are signed in, your strikes are listed at the top of the Ban Board. Only you and the staff can see them. If a strike is wrong, open a support ticket. If you are banned because of it, appeal the ban.",
			"How bans work is set out in the Terms of Service: website bans can be for a number of days or permanent, and bans issued in game last up to 7 days, except for the permanent ban at the third strike.",
			"Only bans you believe are mistaken can be appealed. When a sign-in is refused because of a ban, the site shows the reason, the end date and an appeal form; staff answer the appeal on that page. A banned player who joins a game server is pointed to titan.tf/support.",
		],
		title: "Enforcement and appeals",
	},
	{
		id: "changes",
		texts: [
			"When the rules change, we update the page titan.tf/rules and the date at its top.",
		],
		title: "Changes to the rules",
	},
];

/** What ./screen.ts leaves for the text next to the longest title, "Next" and the website row. */
const PAGE_BYTES = 380;
/** The empty line between two paragraphs. */
const GAP_BYTES = 2;

/** Whole paragraphs only, as many on a page as fit. */
function textPages(texts: readonly string[]): string[][] {
	const pages: string[][] = [];
	let used = 0;
	for (const text of texts) {
		const size = Buffer.byteLength(text) + GAP_BYTES;
		const page = pages.at(-1);
		if (page && used + size <= PAGE_BYTES) {
			page.push(text);
			used += size;
		} else {
			pages.push([text]);
			used = size;
		}
	}
	return pages;
}

/** The banned weapons between the two paragraphs around them on the website. */
async function withWeaponBans(texts: readonly string[]): Promise<string[]> {
	const [why = "", ...after] = texts;
	const { changes } = await liveVersion("ma-bans");
	const bans = balanceBans("ma-bans", changes).map(
		({ name, reason }) => `${name}: ${reason}`
	);
	return [why, ...(bans.length > 0 ? bans : [NO_WEAPON_BANS]), ...after];
}

const sectionRow = ({ id, title }: RuleSection): MenuRow => ({
	id,
	kind: "page",
	text: title,
});

/** "chat" is the first page of a section, "chat:2" its second. */
const PAGE_RE = /^([a-z-]+)(?::(\d{1,2}))?$/u;

export const rulesMenu: PlayerMenu = {
	async screen(_player, page) {
		if (page === "") {
			return {
				rows: RULES.map(sectionRow),
				site: SITE,
				text: [RULES_INTRO],
				title: "Rules",
			};
		}
		const [, id, number = "1"] = PAGE_RE.exec(page) ?? [];
		const section = RULES.find((one) => one.id === id);
		if (!section) {
			throw notFound();
		}
		const pages = textPages(
			section.id === WEAPON_BANS
				? await withWeaponBans(section.texts)
				: section.texts
		);
		const at = Number(number);
		const text = pages[at - 1];
		if (!text) {
			throw notFound();
		}
		const count = pages.length > 1 ? ` ${at}/${pages.length}` : "";
		return {
			rows:
				at < pages.length
					? [{ id: `${section.id}:${at + 1}`, kind: "page", text: "Next" }]
					: [],
			// The game modes are a part of "Game servers" there.
			site: `${SITE}#${section.id === GAME_MODES ? "game-servers" : section.id}`,
			text,
			title: `Rules -> ${section.title}${count}`,
		};
	},
};
