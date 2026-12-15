// SAMPLE system posts for the announcement preview: one per kind, with the
// wording the server writes (services/social/system-posts.ts). Preview only.
import type {
	AuthorSummary,
	FeedPost,
	SystemEvent,
} from "@/components/social/types";

const author = (name: string, n: number): AuthorSummary => ({
	avatar: "",
	badge: null,
	id: `sample-${n}`,
	legacyId: null,
	level: 10 + n,
	name,
	nameColor: "",
	plus: false,
	role: "user",
	steamId: `765611980000000${String(n).padStart(2, "0")}`,
	username: null,
});

const MINUTE = 60_000;
const START = Date.UTC(2026, 10, 29, 12);

const post = (
	n: number,
	kind: string,
	event: SystemEvent | null,
	by: string | null = null,
	extra: Partial<FeedPost> = {}
): FeedPost => ({
	author: by ? author(by, n) : null,
	canDelete: false,
	canEdit: false,
	canModerate: false,
	canReport: false,
	commentCount: n % 4,
	createdAt: new Date(START - n * 37 * MINUTE).toISOString(),
	deleted: 0,
	editedAt: null,
	event,
	html: "",
	id: `sample${String(n).padStart(2, "0")}`,
	kind,
	likeCount: (n * 7) % 23,
	liked: false,
	message: "",
	news: null,
	subscribed: false,
	...extra,
});

export const SAMPLE_SYSTEM_POSTS: FeedPost[] = [
	post(1, "community_challenge_started", {
		href: "/challenges",
		icon: "fist",
		subtitle: "Destroy 1,000 tanks (312/1,000)",
		title: "A new community challenge has started.",
	}),
	post(2, "community_challenge_completed", {
		href: "/challenges",
		icon: "check",
		subtitle:
			"Destroy 1,000 tanks 1,000/1,000 — Everyone who contributed has been rewarded.",
		title: "The community challenge has been completed.",
	}),
	post(3, "daily_raid", {
		href: "/servers",
		icon: "raid",
		subtitle:
			"Play on x1000 servers for a boost in gems and experience points!",
		title: "A new daily raid started",
	}),
	post(4, "blog", {
		banner: "/demo/banners/02.svg",
		href: "/blog/sample",
		icon: "newspaper",
		subtitle: "Patch 4.2: Harvest Moon",
		title: "A blog post was published",
	}),
	post(5, "patch", {
		href: "/patches/4.2",
		icon: "list",
		subtitle: "Patch 4.2",
		title: "A patch note has released",
	}),
	post(
		6,
		"giveaway",
		{
			href: "/casino/giveaways",
			icon: "gift",
			subtitle: "New player starter pack",
			title: "Payload Pat is hosting a new giveaway",
		},
		"Payload Pat"
	),
	post(7, "safe_new", {
		href: "/casino/breakthesafe",
		icon: "bomb",
		subtitle: "Crack it open!",
		title: "A new safe has arrived!",
	}),
	post(8, "safe_unlocked", {
		href: "/casino/breakthesafe",
		icon: "unlock",
		subtitle: "Code 0417 · Pot $182.50",
		title: "The 14th safe was unlocked by Ubersaw Uli",
	}),
	post(9, "safe_exploded", {
		href: "/casino/breakthesafe",
		icon: "explode",
		subtitle: "Better luck with the next one.",
		title: "The 15th safe has exploded!",
	}),
	post(10, "lottery_winner", {
		href: "/casino/lottery",
		icon: "ticket",
		subtitle: "with ticket number 102!",
		title: "Ubersaw Uli has won $27 from Lottery #1",
	}),
	post(11, "marriage", {
		href: "/leaderboards?tab=couples",
		icon: "heart",
		subtitle: "Congratulations to the new couple!",
		title: "Minicrit accepted Redmond's marriage proposal",
	}),
	post(12, "safe_status", {
		href: "/casino/breakthesafe",
		icon: "key",
		subtitle: "with a total of 1,204 unlock attempts.",
		title: "The 16th safe currently has $96.40",
	}),
	post(13, "lottery_status", {
		href: "/casino/lottery",
		icon: "ticket",
		subtitle: "with a total of 418 tickets.",
		title: "Lottery #2 currently has $64",
	}),
	post(
		14,
		"lottery_contribution",
		{
			href: "/casino/lottery",
			icon: "donate",
			subtitle: "worth $4.5 to this week's lottery.",
			title: "Hale Yeah has contributed 1 items",
		},
		"Hale Yeah"
	),
	post(
		15,
		"plus_donation",
		{
			href: "/plus",
			icon: "plus",
			subtitle: "for 1 month of Titan+!",
			title: "Kaboom Kim has donated USD 5.00",
		},
		"Kaboom Kim"
	),
	post(
		16,
		"mystery_box",
		{
			href: "/market",
			icon: "box",
			subtitle: '"Lucky Dip" for $5',
			title: "Redmond has created a mystery box",
		},
		"Redmond"
	),
	post(
		17,
		"lfg",
		{
			href: "/servers/parties",
			icon: "users",
			subtitle: "Titanium Tank tonight 8pm UTC Party",
			title: "Minicrit is looking for 6 players to join their party",
		},
		"Minicrit"
	),
];

/** A player's own post, to see an announcement next to an ordinary one. */
export const SAMPLE_USER_POST: FeedPost = post(18, "user", null, "sol", {
	html: "<p>anyone up for dodgeball later?</p>",
});
