/**
 * SAMPLE DATA for the moderation preview and tests. Fictional players and
 * posts; nothing here comes from the live site.
 */
import type {
	AuthorRecord,
	ModAuthor,
	ModItem,
	ModLogEntry,
	ModPerson,
	ModReport,
	ReportReason,
} from "./types";

const H = 3_600_000;
const D = 24 * H;

export const SAMPLE_ACTOR: ModPerson = {
	avatar: null,
	id: "staff-1",
	name: "Mod Kestrel",
};

const clean: AuthorRecord = {
	banned: false,
	bans: 0,
	mutedUntil: null,
	posts: 0,
	removals: 0,
	warnings: 0,
};

function author(
	id: string,
	name: string,
	joinedDaysAgo: number,
	now: number,
	record: Partial<AuthorRecord> = {},
	role: string | null = null
): ModAuthor {
	return {
		avatar: null,
		id,
		joinedAt: new Date(now - joinedDaysAgo * D).toISOString(),
		name,
		record: { ...clean, ...record },
		role,
		steamId: `7656119800000${id.replace(/\D/gu, "").padStart(4, "0")}`,
	};
}

const people: ModPerson[] = [
	{ avatar: null, id: "p1", name: "Sentry Sam" },
	{ avatar: null, id: "p2", name: "uberchain" },
	{ avatar: null, id: "p3", name: "Medic Mei" },
	{ avatar: null, id: "p4", name: "rocketjumper" },
	{ avatar: null, id: "p5", name: "Pyro Petal" },
	{ avatar: null, id: "p6", name: "crit_kid" },
];

let reportSeq = 0;
function report(
	who: number,
	reason: ReportReason,
	note: string,
	hoursAgo: number,
	now: number
): ModReport {
	reportSeq += 1;
	return {
		createdAt: new Date(now - hoursAgo * H).toISOString(),
		id: `r${reportSeq}`,
		note,
		reason,
		reporter: people[who % people.length],
		ticketNumber: 4100 + reportSeq,
	};
}

export function sampleItems(now: number): ModItem[] {
	reportSeq = 0;
	const base = {
		editedAt: null,
		images: [] as string[],
		removal: null,
		reportsDismissed: false,
		status: "visible" as const,
	};
	const spammer = author("a1", "FREE KEYS 2026", 0.2, now, { posts: 6 });
	const toxic = author("a2", "scoutmain_99", 210, now, {
		posts: 812,
		removals: 3,
		warnings: 2,
	});
	return [
		{
			...base,
			author: spammer,
			body: "Get 100 free Mann Co. keys today only!! Sign in with Steam at steam-keys-gift dot shop, limited stock, first 50 players.",
			context: { href: "/forum", label: "Trading" },
			createdAt: new Date(now - 2 * H).toISOString(),
			id: "t-901",
			kind: "forum_thread",
			locked: false,
			pinned: false,
			reports: [
				report(0, "scam", "Phishing link, fake Steam login.", 1.9, now),
				report(1, "scam", "", 1.7, now),
				report(2, "spam", "Same post in three categories.", 1.2, now),
				report(3, "scam", "", 0.8, now),
			],
			stats: { likes: 0, replies: 2 },
			title: "FREE 100 KEYS GIVEAWAY (official titan event)",
			url: "/forum/threads/901",
		},
		{
			...base,
			author: toxic,
			body: "lmao imagine being this bad at the game. uninstall and go back to your mom's basement, nobody wants you on our server",
			context: {
				href: "/activity/5521",
				label: "Comment on a post by Medic Mei",
			},
			createdAt: new Date(now - 5 * H).toISOString(),
			id: "c-7781",
			kind: "comment",
			reports: [
				report(
					2,
					"harassment",
					"Targeting me again after the match.",
					4.5,
					now
				),
				report(4, "harassment", "", 3.1, now),
			],
			stats: { likes: 3, replies: 0 },
			title: null,
			url: "/activity/5521#comment-7781",
		},
		{
			...base,
			author: spammer,
			body: "Selling unusual hats for half price, add me and pay by gift card. 100% legit, ask anyone.",
			context: { href: "/activity", label: "Activity feed" },
			createdAt: new Date(now - 1.5 * H).toISOString(),
			id: "p-5530",
			kind: "post",
			reports: [report(5, "scam", "Gift card trade scam.", 1.1, now)],
			stats: { likes: 0, replies: 1 },
			title: null,
			url: "/activity/5530",
		},
		{
			...base,
			author: author("a3", "Heavy Weapons Gal", 900, now, { posts: 2410 }),
			body: "Posting the full name and school of the guy who kept spawn camping on Dustbowl last night so everyone knows who he is.",
			context: {
				href: "/profiles/76561198000000044",
				label: "Wall of Engie Ed",
			},
			createdAt: new Date(now - 9 * H).toISOString(),
			id: "w-310",
			kind: "profile_comment",
			reports: [
				report(3, "personal_info", "Posting someone's real name.", 8.6, now),
			],
			stats: { likes: 1, replies: 0 },
			title: null,
			url: "/profiles/76561198000000044#wall-310",
		},
		{
			...base,
			author: author("a4", "demoknight_dan", 75, now, {
				posts: 140,
				warnings: 1,
			}),
			body: "Wallhacks are basically fine on casual servers, everyone uses them anyway. Here's the config I run.",
			context: {
				href: "/forum/threads/880",
				label: "Reply in General Discussion",
			},
			createdAt: new Date(now - 26 * H).toISOString(),
			id: "fr-4412",
			kind: "forum_reply",
			reports: [report(1, "cheating", "Sharing a cheat config.", 20, now)],
			stats: { likes: 0, replies: 0 },
			title: null,
			url: "/forum/threads/880#reply-4412",
		},
		{
			...base,
			author: author("a5", "Spy Crab Club", 400, now, { posts: 310 }),
			body: "Map vote is rigged and the new Arcade farm is pointless. Change my mind.",
			context: { href: "/forum", label: "Feedback" },
			createdAt: new Date(now - 30 * H).toISOString(),
			id: "t-877",
			kind: "forum_thread",
			locked: false,
			pinned: false,
			reports: [report(4, "off_topic", "Just complaining.", 28, now)],
			stats: { likes: 14, replies: 37 },
			title: "Map vote is rigged (change my mind)",
			url: "/forum/threads/877",
		},
		{
			...base,
			author: author("a6", "Medic Mei", 1200, now, { posts: 3021 }),
			body: "Finally hit Titan tier on Titan+! Five years with this community. Thanks to everyone who ubered me through it.",
			context: { href: "/activity", label: "Activity feed" },
			createdAt: new Date(now - 3 * H).toISOString(),
			id: "p-5524",
			images: [],
			kind: "post",
			reports: [],
			stats: { likes: 88, replies: 21 },
			title: null,
			url: "/activity/5524",
		},
		{
			...base,
			author: author("a7", "Engie Ed", 1500, now, { posts: 5120 }, "mod"),
			body: "Server rules reminder: no micspam on 2Fort, no trading in game chat, report cheaters with the !report command.",
			context: { href: "/forum", label: "Announcements" },
			createdAt: new Date(now - 4 * D).toISOString(),
			id: "t-850",
			kind: "forum_thread",
			locked: true,
			pinned: true,
			reports: [],
			stats: { likes: 52, replies: 0 },
			title: "Server rules (read before posting)",
			url: "/forum/threads/850",
		},
		{
			...base,
			author: toxic,
			body: "this whole forum is trash and so are the mods",
			context: { href: "/forum/threads/870", label: "Reply in Feedback" },
			createdAt: new Date(now - 2 * D).toISOString(),
			id: "fr-4390",
			kind: "forum_reply",
			removal: {
				at: new Date(now - 1.8 * D).toISOString(),
				by: SAMPLE_ACTOR,
				note: "Third strike this month.",
				reason: "harassment",
			},
			reports: [report(0, "harassment", "", 47, now)],
			stats: { likes: 0, replies: 0 },
			status: "removed",
			title: null,
			url: "/forum/threads/870#reply-4390",
		},
	];
}

export function sampleLog(now: number): ModLogEntry[] {
	return [
		{
			action: "remove",
			actor: SAMPLE_ACTOR,
			at: new Date(now - 1.8 * D).toISOString(),
			detail: "Harassment: Third strike this month.",
			id: "log-1",
			target: {
				id: "fr-4390",
				kind: "forum_reply",
				label: "this whole forum is trash and so are the mods",
			},
		},
		{
			action: "warn",
			actor: { avatar: null, id: "staff-2", name: "Admin Juniper" },
			at: new Date(now - 2.4 * D).toISOString(),
			detail: "Keep it civil in Feedback.",
			id: "log-2",
			target: { id: "fr-4390", kind: "forum_reply", label: "scoutmain_99" },
		},
		{
			action: "lock",
			actor: { avatar: null, id: "staff-2", name: "Admin Juniper" },
			at: new Date(now - 4 * D).toISOString(),
			detail: "Locked",
			id: "log-3",
			target: {
				id: "t-850",
				kind: "forum_thread",
				label: "Server rules (read before posting)",
			},
		},
	];
}
