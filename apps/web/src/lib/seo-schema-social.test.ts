import { describe, expect, mock, test } from "bun:test";

import type { GuildDetail } from "@hype/contracts/guilds";
import type {
	AuthorSummary,
	FeedPost,
	PrivateProfile,
	ProfileView,
} from "@/components/social/types";

// lib/seo reads the site origin from the env at load; tests have no varlock.
mock.module("@/env", () => ({
	ENV: { NEXT_PUBLIC_APP_URL: "https://titan.tf" },
}));

const {
	guildNode,
	guildSeo,
	isThinProfile,
	monthYear,
	postTitle,
	profileNode,
	profileSeo,
	socialPostingNode,
} = await import("./seo-schema-social");

const STEAM_ID = "76561198012345678";

const user: AuthorSummary = {
	avatar: "https://avatars.steamstatic.com/abc_full.jpg",
	badge: null,
	id: "6560f0c2a1b2c3d4e5f60718",
	legacyId: 812,
	level: 42,
	name: "Heavy",
	nameColor: "#ffffff",
	plus: false,
	role: "user",
	steamId: STEAM_ID,
	username: null,
};

/** The fields of a real `/api/social/profiles/:steamId` answer the SEO reads. */
function profile(over: Partial<ProfileView> = {}): ProfileView {
	return {
		activity: {
			comments: 3,
			forumComments: 1,
			posts: 10,
			threads: 2,
		},
		enlisted: { at: "2015-03-14T12:00:00.000Z", generation: 2 },
		featuredItems: [],
		isOwner: false,
		isPrivate: false,
		ranking: {
			country: null,
			overall: { rank: 1204, total: 88_310 },
			region: null,
		},
		stats: { hoursPlayed: 1532.4 },
		user,
		...over,
	} as unknown as ProfileView;
}

describe("profileSeo", () => {
	test("describes level, rank, hours and enlist date, then the bio", () => {
		const seo = profileSeo(profile(), "Sandvich enjoyer.");
		expect(seo).toEqual({
			description:
				"Heavy on titan.tf: level 42, rank 1,204 of 88,310, 1,532 hours played, enlisted Mar 2015. Sandvich enjoyer.",
			noindex: false,
			title: "Heavy · Profiles",
		});
	});
	test("one hour is one hour, and less than half of one is left out", () => {
		const played = (hoursPlayed: number) =>
			profileSeo(
				profile({
					stats: { hoursPlayed } as unknown as ProfileView["stats"],
				}),
				""
			).description;
		expect(played(1.2)).toContain(", 1 hour played,");
		expect(played(0.3)).not.toContain("played");
	});
	test("a private profile is described as private and kept out of search", () => {
		const stub: PrivateProfile = { isPrivate: true, user, viewable: false };
		expect(profileSeo(stub, "")).toMatchObject({
			description: "Heavy's titan.tf profile is private.",
			noindex: true,
		});
		expect(profileSeo(profile({ isPrivate: true }), "").noindex).toBe(true);
	});
	test("a profile with no play, posts, items or bio is thin", () => {
		const empty = profile({
			activity: {
				comments: 0,
				forumComments: 0,
				posts: 0,
				threads: 0,
			} as ProfileView["activity"],
			ranking: {
				country: null,
				overall: { rank: 0, total: 88_310 },
				region: null,
			},
			stats: { hoursPlayed: null } as unknown as ProfileView["stats"],
		});
		expect(isThinProfile(empty, "")).toBe(true);
		expect(isThinProfile(empty, "Hi")).toBe(false);
		expect(profileSeo(empty, "")).toMatchObject({
			description: "Heavy on titan.tf: level 42, enlisted Mar 2015.",
			noindex: true,
		});
	});
});

describe("profileNode", () => {
	test("counts what the player wrote and their followers", () => {
		const node = profileNode(profile(), "Bio", {
			followers: 7,
			following: 2,
			friends: 1,
			steamId: STEAM_ID,
		});
		const person = node.mainEntity as Record<string, unknown>;
		expect(person).toMatchObject({ identifier: STEAM_ID, name: "Heavy" });
		expect(person.agentInteractionStatistic).toEqual([
			expect.objectContaining({ userInteractionCount: 16 }),
		]);
		expect(person.interactionStatistic).toEqual([
			expect.objectContaining({ userInteractionCount: 7 }),
		]);
	});
	test("no follow counts, no follower statistic", () => {
		const person = profileNode(profile(), "", null).mainEntity as Record<
			string,
			unknown
		>;
		expect(person.interactionStatistic).toBeUndefined();
		expect(person.description).toBeUndefined();
	});
});

const post: FeedPost = {
	author: user,
	canDelete: false,
	canEdit: false,
	canModerate: false,
	canReport: true,
	commentCount: 4,
	createdAt: "2026-12-01T09:00:00.000Z",
	deleted: 0,
	editedAt: null,
	event: null,
	html: "<p>Pop it early.</p>",
	id: "6560f0c2a1b2c3d4e5f60719",
	kind: "user",
	likeCount: 9,
	liked: false,
	message: "Pop it early.",
	news: null,
	subscribed: false,
};

describe("feed posts", () => {
	test("a player's post is a SocialMediaPosting by them", () => {
		const node = socialPostingNode(
			post,
			"Pop it early.",
			`/activity/${post.id}`
		);
		expect(node).toMatchObject({
			"@type": "SocialMediaPosting",
			author: { name: "Heavy" },
			datePublished: post.createdAt,
			text: "Pop it early.",
		});
		expect(postTitle(post)).toBe("Post by Heavy");
	});
	test("bot posts and empty posts get no posting node", () => {
		expect(socialPostingNode(post, "", "/activity/x")).toBeNull();
		expect(
			socialPostingNode({ ...post, author: null }, "Hi", "/activity/x")
		).toBeNull();
	});
	test("a post's title has no colour codes of its author's name", () => {
		const author = { ...user, name: "<#ef8141>Heavy" };
		expect(postTitle({ ...post, author })).toBe("Post by Heavy");
	});
	test("a system post is titled by its event", () => {
		expect(
			postTitle({
				...post,
				event: {
					href: "/raids",
					icon: "raid",
					subtitle: "Raid won",
					title: "Heavy won a raid",
				},
			})
		).toBe("Heavy won a raid");
	});
});

const guild: GuildDetail = {
	guild: {
		color: "#c0392b",
		createdAt: "2026-02-01T00:00:00.000Z",
		description: "Casual pub stompers.",
		emblem: "skull",
		id: "6560f0c2a1b2c3d4e5f60720",
		joinMode: "open",
		memberCap: 20,
		memberCount: 12,
		name: "Mann Co",
		owner: null,
		playtimeHours: 845.5,
		position: 4,
		score: 120_400,
		tag: "MANN",
	},
	members: [
		{
			avatar: user.avatar,
			hoursPlayed: 100,
			joinedAt: "2026-02-01T00:00:00.000Z",
			level: 42,
			name: "Heavy",
			nameColor: "#ffffff",
			rank: "owner",
			steamId: STEAM_ID,
			userId: user.id,
			xp: 1000,
		},
	],
	pending: null,
	viewer: {
		canJoin: false,
		guildTag: null,
		pending: null,
		rank: null,
		signedIn: false,
		staff: { disband: false, manage: false, rename: false },
		userId: null,
	},
} as GuildDetail;

describe("guilds", () => {
	test("the description leads with members, XP, board place and founding month", () => {
		expect(guildSeo(guild)).toEqual({
			description:
				"Mann Co (MANN), a titan.tf guild: 12 of 20 members, 120,400 XP, rank 4 on the guild board, 846 hours played, founded Feb 2026. Casual pub stompers.",
			title: "[MANN] Mann Co · Guilds",
		});
	});
	test("the Organization node lists its members as people", () => {
		const node = guildNode(guild);
		expect(node).toMatchObject({
			"@type": "Organization",
			alternateName: "[MANN]",
			foundingDate: "2026-02-01T00:00:00.000Z",
			name: "Mann Co",
			url: "https://titan.tf/guilds/MANN",
		});
		expect(node.member).toEqual([
			expect.objectContaining({ "@type": "Person", name: "Heavy" }),
		]);
	});
});

describe("monthYear", () => {
	test("formats in UTC and refuses a broken date", () => {
		expect(monthYear("2015-03-01T00:30:00.000Z")).toBe("Mar 2015");
		expect(monthYear("nope")).toBeNull();
		expect(monthYear(null)).toBeNull();
	});
});
