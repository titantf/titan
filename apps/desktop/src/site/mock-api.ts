// Browser-only stand-in for the site's API behind `site_api` (vite dev and
// the e2e suite, like lib/mock.ts): a small feed held in memory, so the Feed
// page can be used and screenshotted. `?mock=signed-in` signs the viewer in;
// `?mock=feed-pictures` adds posts with pictures on other hosts;
// `?mock=worn-look` gives players a hat and a play streak;
// `?mock=news` has something new on titan.tf for the sidebar's counters.
import { NEWS_PATH, type News } from "@hype/contracts/whats-new";

import type { SiteAnswer, SiteCall } from "./answer";

const NOW = Date.parse("2026-12-16T12:00:00Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

const LIKE_ROUTE = /^\/api\/social\/posts\/(\w+)\/like$/u;
const COMMENTS_ROUTE = /^\/api\/social\/posts\/(\w+)\/comments$/u;

const VIEWER_STEAM_ID = "76561198000000001";

function author(n: number, name: string, level: number) {
	return {
		avatar: "",
		badge: null,
		id: `user-${n}`,
		legacyId: null,
		level,
		name,
		nameColor: "",
		plus: false,
		role: "user",
		steamId: `7656119800000000${n}`,
		username: null,
	};
}

const VIEWER = author(1, "Scrap Baron", 42);
const MEDIC = author(2, "Medic Main", 17);
const PUSHER = author(3, "Payload Pusher", 88);

const escapeHtml = (text: string) =>
	text.replace(
		/[&<>"]/gu,
		(c) => ({ '"': "&quot;", "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c] ?? c
	);

function post(
	id: string,
	who: ReturnType<typeof author>,
	text: string,
	minutes: number,
	likes = 0
) {
	return {
		author: who,
		canDelete: who.id === VIEWER.id,
		canEdit: who.id === VIEWER.id,
		canModerate: false,
		canReport: who.id !== VIEWER.id,
		commentCount: 0,
		createdAt: ago(minutes),
		deleted: 0,
		editedAt: null,
		event: null,
		html: `<p>${escapeHtml(text)}</p>`,
		id,
		kind: "post",
		likeCount: likes,
		liked: false,
		message: text,
		news: null,
		subscribed: false,
	};
}

type Post = Omit<ReturnType<typeof post>, "author" | "event"> & {
	author: ReturnType<typeof author> | null;
	event: {
		href: string;
		icon: string;
		subtitle: string;
		title: string;
	} | null;
};

/** A post the site writes itself, drawn as an announcement banner. */
function announcement(id: string, kind: string, minutes: number): Post {
	return {
		...post(id, MEDIC, "", minutes, 3),
		author: null,
		canReport: false,
		event: {
			href: "/casino/breakthesafe",
			icon: "key",
			subtitle: "with a total of 318 unlock attempts.",
			title: "The 135th safe currently has $36,319",
		},
		html: "",
		kind,
	};
}
type Comment = Record<string, unknown> & { id: string; postId: string };

const mocked = (flag: string) =>
	new URLSearchParams(window.location.search)
		.get("mock")
		?.split(",")
		.includes(flag) ?? false;

/** A post as players write them on titan.tf: Markdown pictures on any host. */
function pictures(
	id: string,
	who: ReturnType<typeof author>,
	text: string,
	minutes: number,
	sources: string[]
): Post {
	const made = post(id, who, text, minutes);
	const imgs = sources.map((src) => `<p><img alt="" src="${src}"></p>`);
	return { ...made, html: (text ? made.html : "") + imgs.join("") };
}

/** `?mock=feed-pictures` (#743): pictures from other hosts, one a dead link. */
const PICTURE_POSTS: Post[] = [
	pictures("pp1", PUSHER, "", 30, [
		"https://media.discordapp.net/attachments/1/2/upward.png",
		"https://media1.tenor.com/m/a/speed.gif",
	]),
	pictures("pp2", MEDIC, "Our crest for the Thunder Mountain opening.", 60, [
		"https://media.titan.tf/posts/crest.webp",
	]),
	pictures("pp3", PUSHER, "", 80, ["https://i.imgur.com/gone.png"]),
];

const posts: Post[] = [
	post("p3", MEDIC, "Uber ready on the second point, who is pushing?", 12, 4),
	...(mocked("feed-pictures") ? PICTURE_POSTS : []),
	post(
		"p2",
		PUSHER,
		"New personal best on Upward: 3 caps in 4 minutes.",
		95,
		11
	),
	announcement("p1s", "safe_status", 200),
	post("p1", MEDIC, "Anyone up for a Mann vs Machine run tonight?", 400, 2),
];
const comments: Comment[] = [];
let nextId = 10;

const signedIn = () => mocked("signed-in");

function viewer() {
	return {
		balances: {},
		level: VIEWER.level,
		plus: false,
		profile: {
			activityStreak: 3,
			avatar: "",
			createdAt: ago(60 * 24 * 400),
			daily: {},
			id: VIEWER.id,
			legacyId: null,
			name: VIEWER.name,
			nameColor: "",
			plusUntil: null,
			score: 0,
			steamId: VIEWER_STEAM_ID,
			username: null,
		},
		seenBadges: [],
		unreadNotifications: 0,
		unviewedNotifications: 0,
		user: {
			id: VIEWER.id,
			image: null,
			name: VIEWER.name,
			role: "user",
			steamId: VIEWER_STEAM_ID,
		},
	};
}

const json = (status: number, body: unknown): SiteAnswer => ({
	body: JSON.stringify(body),
	contentType: "application/json",
	requestId: `mock-${nextId}`,
	retryAfter: null,
	status,
});

const textOf = (body: string | null) =>
	String((JSON.parse(body ?? "{}") as { content?: string }).content ?? "");

function write(request: SiteCall, route: string): SiteAnswer | null {
	if (!signedIn()) {
		return json(401, { error: "Sign in first." });
	}
	if (request.method === "POST" && route === "/api/social/posts") {
		const text = textOf(request.body);
		nextId += 1;
		const made = post(`p${nextId}`, VIEWER, text, 0);
		posts.unshift(made);
		return json(200, { post: made, reward: null });
	}
	const like = route.match(LIKE_ROUTE);
	const target = posts.find((p) => p.id === like?.[1]);
	if (request.method === "PUT" && target) {
		const { liked } = JSON.parse(request.body ?? "{}") as { liked: boolean };
		target.likeCount += Number(liked) - Number(target.liked);
		target.liked = liked;
		return json(200, { likeCount: target.likeCount, liked, reward: null });
	}
	const commentOn = route.match(COMMENTS_ROUTE);
	const on = posts.find((p) => p.id === commentOn?.[1]);
	if (request.method === "POST" && on) {
		const text = textOf(request.body);
		nextId += 1;
		const comment = {
			author: VIEWER,
			byPostAuthor: on.author?.id === VIEWER.id,
			canDelete: true,
			canReport: false,
			createdAt: ago(0),
			html: `<p>${escapeHtml(text)}</p>`,
			id: `c${nextId}`,
			likeCount: 0,
			liked: false,
			likedByPostAuthor: false,
			message: text,
			postId: on.id,
			replyTo: null,
		};
		comments.push(comment);
		on.commentCount += 1;
		return json(200, { comment, reward: null });
	}
	return null;
}

/** `?mock=worn-look` (#1604): the account and a player of the chat dressed up. */
const WORN_STREAKS = { "76561198000000000": 12, "76561198000000001": 5 };
const WORN_LEVELS = {
	"76561198000000000": { flair: { hat: "hat-party" }, level: 42 },
	"76561198000000001": { flair: { hat: "hat-halo" }, level: 17 },
};

const NEWS: News = {
	off: [],
	sections: [
		{ at: ago(0), claim: false, count: 2, id: "offers", ids: [] },
		{ at: ago(0), claim: false, count: 1, id: "outpost", ids: [] },
		{ at: ago(0), claim: false, count: 120, id: "supply", ids: [] },
		{ at: ago(0), claim: true, count: 1, id: "events", ids: [] },
	],
};

function read(route: string, query: URLSearchParams): SiteAnswer | null {
	if (route === NEWS_PATH && mocked("news")) {
		return json(200, NEWS);
	}
	if (route === "/api/social/streaks") {
		return json(200, { streaks: mocked("worn-look") ? WORN_STREAKS : {} });
	}
	if (route === "/api/social/levels") {
		return json(200, { levels: mocked("worn-look") ? WORN_LEVELS : {} });
	}
	if (route === "/api/core/viewer") {
		return json(200, signedIn() ? viewer() : null);
	}
	if (route === "/api/social/feed") {
		const after = query.get("after");
		const inScope = (p: (typeof posts)[number]) =>
			query.get("scope") !== "trending" || p.likeCount > 0;
		const items = after ? [] : posts.filter(inScope).map((p) => ({ ...p }));
		return json(200, { items, nextCursor: null });
	}
	const commentsOf = route.match(COMMENTS_ROUTE);
	if (commentsOf) {
		return json(200, {
			items: comments.filter((c) => c.postId === commentsOf[1]),
		});
	}
	if (route.startsWith("/api/social/follows/")) {
		return json(
			200,
			route.endsWith("/counts")
				? { followers: 0, following: 0 }
				: { following: false }
		);
	}
	return null;
}

export function mockSiteApi(request: SiteCall): Promise<SiteAnswer> {
	const url = new URL(request.path, "https://titan.tf");
	const answer =
		request.method === "GET"
			? read(url.pathname, url.searchParams)
			: write(request, url.pathname);
	return Promise.resolve(answer ?? json(404, { error: "Not in the mock." }));
}
