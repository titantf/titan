// Browser-only stand-in for the site's API behind `site_api` (vite dev and
// the e2e suite, like lib/mock.ts): a small feed held in memory, so the Feed
// page can be used and screenshotted. `?mock=signed-in` signs the viewer in;
// `?mock=feed-pictures` adds posts with pictures on other hosts;
// `?mock=worn-look` gives players a hat and a play streak;
// `?mock=storm` has an Overcharge Storm on, `?mock=storm-next` one in 2 hours;
// `?mock=news` has something new on titan.tf for the sidebar's counters;
// `?mock=messages` has private chats (mock-messages.ts); mock-party.ts has the
// parties and who wants to play, mock-seen.ts the settings that are new,
// mock-sponsor.ts the sponsor lines.
import {
	cleanFeedChoice,
	type FeedChoice,
	feedChoiceOfKey,
	NO_FILTER,
} from "@hype/contracts/feed-kinds";
import { FEED_PLACES_PATH, type FeedPlaces } from "@hype/contracts/feed-places";
import type { MediaUpload } from "@hype/contracts/media-uploads";
import type { StormsAnswer } from "@hype/contracts/overcharge-storm";
import {
	PLAYER_SETTING_DEFAULTS,
	type PlayerSettingsPatch,
	type PlayerSettingsResponse,
} from "@hype/contracts/player-settings";
import {
	type NotificationPreferences,
	PUSH_CATEGORIES,
	type PushCategory,
} from "@hype/contracts/push";
import type { UpdatesPage } from "@hype/contracts/updates";
import { NEWS_PATH, type News } from "@hype/contracts/whats-new";

import type { SiteAnswer, SiteCall } from "./answer";
import {
	ago,
	author,
	json,
	MEDIC,
	mocked,
	PUSHER,
	signedIn,
	VIEWER,
} from "./mock-base";
import HUD_DEFAULTS from "./mock-hud-defaults.txt?raw";
import { mockChats, unreadChats } from "./mock-messages";
import { mockParty } from "./mock-party";
import { mockSeen, seenBadges } from "./mock-seen";
import { mockSponsor } from "./mock-sponsor";

const LIKE_ROUTE = /^\/api\/social\/posts\/(\w+)\/like$/u;
const COMMENTS_ROUTE = /^\/api\/social\/posts\/(\w+)\/comments$/u;

const VIEWER_STEAM_ID = "76561198000000001";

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
		kind: "user",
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

/** The account's feed filter (#1707). */
const FILTER_PATH = "/api/social/feed/filter";
let savedFilter: FeedChoice = NO_FILTER;
/** How far the account read the feed (#6991). */
let places: FeedPlaces = {};
const choiceOf = (query: URLSearchParams) => feedChoiceOfKey(query.toString());

const STORMS_PATH = "/api/events/storms";
const PREFS_PATH = "/api/core/settings/notifications";

/** 15 minutes from `minutes` after now, by the browser's own clock. */
const stormIn = (minutes: number) => {
	const start = Date.now() + minutes * 60_000;
	return {
		endsAt: new Date(start + 15 * 60_000).toISOString(),
		id: "ocs-20261216-1",
		kind: "overcharge" as const,
		startsAt: new Date(start).toISOString(),
	};
};

/** The Overcharge Storms (#1973). */
const storms = (): StormsAnswer => ({
	active: mocked("storm") ? stormIn(-5) : null,
	now: new Date().toISOString(),
	upcoming: mocked("storm-next") ? [stormIn(120)] : [],
});

let prefs: NotificationPreferences = {
	categories: Object.fromEntries(
		PUSH_CATEGORIES.map((category) => [category, true])
	) as Record<PushCategory, boolean>,
	eventReminders: true,
	guildGiveaways: true,
	launcher: true,
	launcherQuietInGame: true,
	newVotes: true,
	push: true,
	quietHours: { enabled: false, end: 480, start: 1320, timezone: "" },
	showPrivateText: true,
	stormReminders: false,
	voteResults: true,
	wishlistBack: true,
	wishlistSale: true,
};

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
		seenBadges: seenBadges(),
		showAds: mocked("sponsor") && !mocked("no-ads"),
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

/** The account's settings (#814): no Titan+, no staff, no guild, no title. */
const SETTINGS_PATH = "/api/core/player-settings";
let playerSettings = { ...PLAYER_SETTING_DEFAULTS };
const settingsAnswer = (): PlayerSettingsResponse => ({
	lockedOptions: { chatPrefix: [21, 22, 23, 24, 25, 30, 31, 32] },
	lockedSettings: [],
	saved: [],
	updatedAt: {},
	values: playerSettings,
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
	if (request.method === "PUT" && route === FILTER_PATH) {
		savedFilter = cleanFeedChoice(JSON.parse(request.body ?? "{}"));
		return json(200, savedFilter);
	}
	if (request.method === "PUT" && route === FEED_PLACES_PATH) {
		places = { ...places, ...JSON.parse(request.body ?? "{}") };
		return json(200, places);
	}
	if (request.method === "PATCH" && route === PREFS_PATH) {
		prefs = { ...prefs, ...JSON.parse(request.body ?? "{}") };
		return json(200, prefs);
	}
	if (request.method === "PATCH" && route === SETTINGS_PATH) {
		const patch = JSON.parse(request.body ?? "{}") as PlayerSettingsPatch;
		playerSettings = { ...playerSettings, ...patch };
		return json(200, settingsAnswer());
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

/** With `?mock=messages` the chats with something unread, too. */
function news(): News {
	const count = signedIn() ? unreadChats() : 0;
	const sections = mocked("news") ? NEWS.sections : [];
	return {
		...NEWS,
		sections: count
			? [
					...sections,
					{ at: ago(0), claim: false, count, id: "messages", ids: [] },
				]
			: sections,
	};
}

/** What players wear, and the card of one of them. */
function lookAnswer(route: string): SiteAnswer | null {
	if (route === "/api/social/streaks") {
		return json(200, { streaks: mocked("worn-look") ? WORN_STREAKS : {} });
	}
	if (route === "/api/social/levels") {
		return json(200, { levels: mocked("worn-look") ? WORN_LEVELS : {} });
	}
	// The player card (#1834): who someone is, their look, and no more.
	const who = Object.entries(WORN_LEVELS).find(
		([steamId]) => route === `/api/social/profiles/${steamId}`
	);
	if (who && mocked("worn-look")) {
		const [steamId, { flair, level }] = who;
		const user = { ...author(2, "Kiwi", level), flair, steamId };
		return json(200, { isPrivate: true, user, viewable: false });
	}
	return null;
}

const update = (
	id: string,
	type: UpdatesPage["items"][number]["type"],
	title: string,
	minutes: number
): UpdatesPage["items"][number] => ({
	cover: null,
	date: ago(minutes),
	href: `/updates/${id}`,
	id,
	major: false,
	slug: id,
	source: { kind: "titan" },
	summary: "",
	title,
	type,
});

const UPDATES: UpdatesPage = {
	items: [
		update("snow-servers", "new", "Snow falls on every server", 90),
		update("chest-fix", "fix", "Chests open again after a map change", 1500),
		update("winter-sale", "promo", "Winter sale: 20% off Titan+", 4300),
	],
	limit: 24,
	page: 1,
	pages: 1,
	total: 3,
};

/** The account's own answers: who it is, its reminders and its settings. */
function accountAnswer(route: string): SiteAnswer | null {
	if (route === "/api/core/viewer") {
		return json(200, signedIn() ? viewer() : null);
	}
	if (route !== PREFS_PATH && route !== SETTINGS_PATH) {
		return null;
	}
	if (!signedIn()) {
		return json(401, { error: "Sign in first." });
	}
	return json(200, route === PREFS_PATH ? prefs : settingsAnswer());
}

function read(route: string, query: URLSearchParams): SiteAnswer | null {
	if (route === "/api/updates") {
		return json(200, UPDATES);
	}
	if (route === NEWS_PATH && (mocked("news") || mocked("messages"))) {
		return json(200, news());
	}
	// TF2's own placement, as titan.tf reads it from the game's files.
	if (route === "/api/hud/defaults") {
		// Read each time: a test takes the scenario out of the address.
		if (mocked("hud-down")) {
			return json(500, { error: "Internal error" });
		}
		return { ...json(200, null), body: HUD_DEFAULTS };
	}
	// No picture of a map: each shows the cover of its mode, which is bundled.
	if (route === "/api/maps/covers") {
		return json(200, { covers: {} });
	}
	if (route === STORMS_PATH) {
		return json(200, storms());
	}
	const known = accountAnswer(route) ?? lookAnswer(route);
	if (known) {
		return known;
	}
	if (route === FILTER_PATH) {
		return json(200, savedFilter);
	}
	if (route === FEED_PLACES_PATH) {
		return json(200, places);
	}
	if (route === "/api/social/feed") {
		const after = query.get("after");
		const inScope = (p: (typeof posts)[number]) =>
			query.get("scope") !== "trending" || p.likeCount > 0;
		const hidden = new Set<string>(choiceOf(query).off);
		const items = after
			? []
			: posts
					.filter((p) => inScope(p) && !hidden.has(p.kind))
					.map((p) => ({ ...p }));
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
		mockChats(request, url) ??
		mockParty(request, url) ??
		mockSeen(request, url) ??
		mockSponsor(request, url) ??
		(request.method === "GET"
			? read(url.pathname, url.searchParams)
			: write(request, url.pathname));
	return Promise.resolve(answer ?? json(404, { error: "Not in the mock." }));
}

/** A picture sent through `site_upload`: it stays in this page. */
export function mockUpload(picture: Blob): Promise<SiteAnswer> {
	const stored: MediaUpload = {
		animated: false,
		bytes: picture.size,
		height: 128,
		id: "0123456789abcdef0123456789abcdef",
		type: "image/webp",
		url: URL.createObjectURL(picture),
		width: 128,
	};
	return Promise.resolve(json(200, stored));
}
