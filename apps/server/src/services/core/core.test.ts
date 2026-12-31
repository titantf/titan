import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	EmoteModel,
	LedgerEntryModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	ReferralModel,
} from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import {
	invalidateEmoteCache,
	refreshEmoteCache,
	renderContentMarkdown,
	renderMarkdownWithTokens,
	renderRichTextSync,
	videoEmbedUrl,
} from "./format";
import { calculateLevel } from "./level";
import {
	linkFor,
	notificationFilterQuery,
	notificationViewQuery,
} from "./notifications";
import { claimReferral, ReferralError } from "./referrals";
import { parseFlags, roleFromFlags } from "./roles";
import { escapeRegex, searchUsers } from "./search";
import { generateSecretKey, STEAM_TRADE_URL_RE } from "./settings";
import { parseUserAgent } from "./user-agent";

const REFERRAL_REASON_RE = /^referral\./u;
const SECRET_RE = /^[0-9a-zA-Z]{8}$/u;
const DB_URL = SERVER_TEST_DB_URL;

beforeAll(async () => {
	await mongoose.connect(DB_URL);
	await resetTestDatabase();
	await Promise.all([
		ProfileModel.init(),
		ReferralModel.init(),
		NotificationModel.init(),
		LedgerEntryModel.init(),
	]);
	await Promise.all([
		ProfileModel.createCollection(),
		ReferralModel.createCollection(),
		NotificationModel.createCollection(),
		LedgerEntryModel.createCollection(),
	]);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

let seq = 0;
async function makeProfile(extra: Record<string, unknown> = {}) {
	seq += 1;
	const userId = new mongoose.Types.ObjectId();
	const steamId = String(76_561_198_000_000_000n + BigInt(seq));
	await ProfileModel.create({
		name: `player${seq}`,
		steamId,
		userId,
		...extra,
	});
	return { steamId, userId };
}

describe("calculateLevel (legacy CalculateLevel)", () => {
	test("matches the legacy formula", () => {
		expect(calculateLevel(0)).toBe(1);
		expect(calculateLevel(999)).toBe(1);
		expect(calculateLevel(5500)).toBe(5);
		expect(calculateLevel(25_000)).toBe(25);
		expect(calculateLevel(44_999)).toBe(25);
		expect(calculateLevel(45_000)).toBe(26);
		expect(calculateLevel(125_000)).toBe(30);
	});
});

describe("referrals", () => {
	beforeEach(async () => {
		await ReferralModel.deleteMany({});
	});

	// The reward itself (paid later, once) is covered by referral-rewards.test.ts.
	test("records one waiting referral under concurrency and pays nothing yet", async () => {
		const referrer = await makeProfile({ legacyId: 4242 });
		const referred = await makeProfile();
		const attempts = await Promise.allSettled(
			Array.from({ length: 8 }, () =>
				claimReferral({ code: "4242", userId: referred.userId })
			)
		);
		const ok = attempts.filter((a) => a.status === "fulfilled");
		expect(ok).toHaveLength(1);
		for (const a of attempts) {
			if (a.status === "rejected") {
				expect(a.reason).toBeInstanceOf(ReferralError);
				expect((a.reason as ReferralError).code).toBe("ALREADY_REFERRED");
			}
		}
		const [r1, r2] = await Promise.all([
			ProfileModel.findOne({ userId: referrer.userId }).lean(),
			ProfileModel.findOne({ userId: referred.userId }).lean(),
		]);
		expect(r1?.gems).toBe(0);
		expect(r2?.gems).toBe(0);
		expect(
			await ReferralModel.countDocuments({
				referredSteamId: referred.steamId,
				status: "waiting",
			})
		).toBe(1);
		expect(
			await NotificationModel.countDocuments({ type: "referral.waiting" })
		).toBe(2);
		expect(
			await NotificationModel.countDocuments({ type: "referral.reward" })
		).toBe(0);
		expect(
			await LedgerEntryModel.countDocuments({ reason: REFERRAL_REASON_RE })
		).toBe(0);
	});

	test("accepts SteamID64 codes and rejects self / old / unknown", async () => {
		const referrer = await makeProfile();
		const fresh = await makeProfile();
		await expect(
			claimReferral({ code: fresh.steamId, userId: fresh.userId })
		).rejects.toMatchObject({ code: "SELF_REFERRAL" });
		await expect(
			claimReferral({ code: "99999999", userId: fresh.userId })
		).rejects.toMatchObject({ code: "INVALID_CODE" });
		const imported = await makeProfile({ legacyId: 777 });
		await expect(
			claimReferral({ code: referrer.steamId, userId: imported.userId })
		).rejects.toMatchObject({ code: "NOT_NEW_ACCOUNT" });
		const result = await claimReferral({
			code: referrer.steamId,
			userId: fresh.userId,
		});
		// `gems` is the size of the reward that is paid later; nothing was paid.
		expect(result).toMatchObject({ gems: 5000, paid: false, state: "waiting" });
	});
});

describe("search", () => {
	test("escapes regex and orders by score", async () => {
		await makeProfile({ name: "Searchable Low", score: 10 });
		await makeProfile({ name: "Searchable High", score: 90_000 });
		await makeProfile({ name: "a.*b", score: 1 });
		const hits = await searchUsers("searchable");
		expect(hits.map((h) => h.name)).toEqual([
			"Searchable High",
			"Searchable Low",
		]);
		expect(hits[0]?.level).toBe(28);
		expect(await searchUsers(".*")).toHaveLength(0);
		expect(await searchUsers("A.*")).toHaveLength(1);
		expect(escapeRegex("a.*(b)")).toBe("a\\.\\*\\(b\\)");
	});
});

describe("notifications", () => {
	test("deep links follow the legacy routing", () => {
		expect(
			linkFor({ payload: { parameters: "12" }, title: "Support Reply" })
		).toBe("/tickets/12");
		expect(
			linkFor({
				payload: { parameters: "thread/5#comment9" },
				title: "New Reply",
			})
		).toBe("/forum/thread/5#comment9");
		expect(
			linkFor({ payload: { parameters: "77" }, title: "Coinflip #77 won" })
		).toBe("/arcade/coinflips/77");
		for (const title of ["Order Delivered", "Order Failed"]) {
			expect(linkFor({ payload: { orders: [] }, title })).toBe("/orders");
		}
		expect(
			linkFor({ payload: { parameters: "<script>" }, title: "x" })
		).toBeNull();
		expect(linkFor({ payload: { href: "//evil.com" }, title: "x" })).toBeNull();
		expect(linkFor({ payload: { href: "/inventory" }, title: "x" })).toBe(
			"/inventory"
		);
	});

	test("a like of a comment opens the comment, also when stored without it", () => {
		const post = `/activity/${"a".repeat(24)}`;
		const targetId = "b".repeat(24);
		const type = "social.comment_like";
		const exact = `${post}#comment-${targetId}`;
		expect(linkFor({ payload: { href: post, targetId }, type })).toBe(exact);
		expect(linkFor({ payload: { href: exact, targetId }, type })).toBe(exact);
		expect(
			linkFor({ payload: { href: post, targetId }, type: "social.like" })
		).toBe(post);
	});

	test("a trade offer's notification opens that offer", () => {
		const tradeId = "c".repeat(24);
		const title = "Trade Offer #12";
		expect(
			linkFor({ payload: { tradeId }, title, type: "trade.received" })
		).toBe(`/trading#trade-${tradeId}`);
		expect(
			linkFor({ payload: { tradeId }, title, type: "trade.accepted" })
		).toBe(`/trading/history#trade-${tradeId}`);
		// Old rows without the id keep the list.
		expect(linkFor({ payload: {}, title })).toBe("/trading");
	});

	test("year filter selects the calendar year", () => {
		const q = notificationFilterQuery("u", { kind: "year", year: 2020 }) as {
			createdAt: { $gte: Date; $lt: Date };
		};
		expect(q.createdAt.$gte.toISOString()).toBe("2020-01-01T00:00:00.000Z");
		expect(q.createdAt.$lt.toISOString()).toBe("2021-01-01T00:00:00.000Z");
	});

	test("view query combines category, year, unread and search", () => {
		const q = notificationViewQuery("u", {
			category: "forum",
			q: "a.b(",
			unread: true,
			year: 2024,
		}) as Record<string, unknown> & {
			$or: { title: RegExp }[];
			createdAt: { $gte: Date };
		};
		expect(q.recipientId).toBe("u");
		expect(q.category).toBe("forum");
		expect(q.read).toBe(false);
		expect(q.createdAt.$gte.toISOString()).toBe("2024-01-01T00:00:00.000Z");
		// The search is literal text: its regex characters are escaped.
		expect(q.$or[0]?.title.source).toBe(String.raw`a\.b\(`);
		expect(q.$or[0]?.title.test("xA.B(y")).toBe(true);
		expect(q.$or[0]?.title.test("axb(")).toBe(false);
		expect(q.$or[0]?.title.flags).toBe("iu");
	});

	test("view query ignores unknown categories and keeps the legacy filter", () => {
		expect(notificationViewQuery("u", { category: "nope" })).toEqual({
			recipientId: "u",
		});
		expect(notificationViewQuery("u", { filter: "trading" })).toEqual({
			category: "trading",
			recipientId: "u",
		});
		expect(
			notificationViewQuery("u", { category: "store", filter: "trading" })
		).toEqual({ category: "store", recipientId: "u" });
		expect(notificationViewQuery("u", { q: "   " })).toEqual({
			recipientId: "u",
		});
	});
});

describe("settings & misc helpers", () => {
	test("trade URL regex is anchored", () => {
		const good =
			"https://steamcommunity.com/tradeoffer/new/?partner=123&token=Ab_c-1";
		expect(STEAM_TRADE_URL_RE.test(good)).toBe(true);
		expect(STEAM_TRADE_URL_RE.test(`${good}"><script>`)).toBe(false);
		expect(STEAM_TRADE_URL_RE.test(`javascript:${good}`)).toBe(false);
	});

	test("secret keys are 8 alphanumerics", () => {
		const keys = new Set(Array.from({ length: 50 }, () => generateSecretKey()));
		expect(keys.size).toBe(50);
		for (const k of keys) {
			expect(k).toMatch(SECRET_RE);
		}
	});

	test("role flags", () => {
		expect(parseFlags("abcfjkot:80")).toEqual({
			flags: "abcfjkot",
			immunity: 80,
		});
		expect(roleFromFlags("rt")).toBe("user");
		expect(roleFromFlags("o")).toBe("mod");
		expect(roleFromFlags("bo")).toBe("admin");
		expect(roleFromFlags("z")).toBe("root");
	});

	test("user agent parsing", () => {
		const chrome = parseUserAgent(
			"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"
		);
		expect(chrome).toEqual({
			browser: "Chrome",
			mobile: false,
			os: "Windows 10/11",
		});
		const iphone = parseUserAgent(
			"Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Version/17.0 Mobile Safari/604.1"
		);
		expect(iphone.os).toBe("iPhone");
		expect(iphone.mobile).toBe(true);
	});

	test("browsers built on Chrome go by their own names", () => {
		for (const client of [
			"Valve Steam GameOverlay/1733265492",
			"Valve Steam Client/default/1733265492",
		]) {
			expect(
				parseUserAgent(
					`Mozilla/5.0 (Windows; U; Windows NT 10.0; en-US; ${client}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.6478.183 Safari/537.36`
				)
			).toEqual({ browser: "Steam", mobile: false, os: "Windows 10/11" });
		}
		expect(
			parseUserAgent(
				"Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36"
			)
		).toEqual({ browser: "Samsung Internet", mobile: true, os: "Android" });
	});

	test("the launcher and the phone app go by their own names", () => {
		expect(parseUserAgent("TitanDesktop/1.4.0")).toEqual({
			browser: "Titan Launcher",
			mobile: false,
			os: "desktop",
		});
		expect(parseUserAgent("okhttp/4.12.0")).toEqual({
			browser: "Titan app",
			mobile: true,
			os: "Android",
		});
		expect(
			parseUserAgent("Titan/1 CFNetwork/1568.300.101 Darwin/24.2.0")
		).toEqual({ browser: "Titan app", mobile: true, os: "iOS" });
	});

	test("rich text escapes HTML and renders legacy tags", () => {
		const html = renderRichTextSync(
			"<img src=x onerror=alert(1)> **b** [spoiler]s[/spoiler] [color: red]r[/color]\n\n[center]c[/center]\n[video]https://youtu.be/dQw4w9WgXcQ[/video]"
		);
		expect(html).not.toContain("<img");
		expect(html).toContain("&lt;img");
		expect(html).toContain("<strong>b</strong>");
		expect(html).toContain(
			'<span aria-expanded="false" aria-label="Spoiler, press to reveal" class="spoiler" role="button" tabindex="0">s</span>'
		);
		expect(html).toContain('<span class="text-danger">r</span>');
		expect(html).toContain('<div class="text-center">');
		expect(html).toContain(
			"https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"
		);
		expect(videoEmbedUrl("javascript:alert(1)")).toBeNull();
		expect(renderRichTextSync("[x](javascript:alert(1))")).not.toContain(
			"javascript:"
		);
	});

	test("a spoiler over several paragraphs hides all of them", () => {
		const html = renderRichTextSync(
			"intro\n[spoiler]\npara one\n\n- a\n- b\n[video]https://youtu.be/dQw4w9WgXcQ[/video]\n[/spoiler]\nafter"
		);
		expect(html).toStartWith(
			'<p>intro</p>\n<div aria-expanded="false" aria-label="Spoiler, press to reveal" class="spoiler" role="button" tabindex="0"><p>para one</p>'
		);
		expect(html).toContain("<li>a</li>");
		// The [video] line right under "- b" continues that item (Markdown
		// lazy continuation), so the embed sits in the last item, still inside
		// the spoiler.
		expect(html).toContain('<li>b<div class="embed"><iframe');
		expect(html).toEndWith("</li>\n</ul>\n</div><p>after</p>\n");
		expect(html).not.toContain("[spoiler]");
		expect(html).not.toContain("[/spoiler]");
	});

	test("a one-line spoiler at a line start stays inline", () => {
		expect(renderRichTextSync("Here:\n[spoiler]KEY[/spoiler]\nthanks")).toBe(
			'<p>Here:<br /><span aria-expanded="false" aria-label="Spoiler, press to reveal" class="spoiler" role="button" tabindex="0">KEY</span><br />thanks</p>\n'
		);
	});
});

describe("renderContentMarkdown (published user content)", () => {
	test("expands :emote:, !thread and !item like the preview", async () => {
		await EmoteModel.create({
			image: "https://cdn.example/emotes/pog.png",
			name: "Pog",
			steamId: "76561198000000001",
		});
		invalidateEmoteCache();
		await refreshEmoteCache();
		const md = "hi :pog: see !thread 12 and !item 7 `:pog:` :nope:";
		const html = renderContentMarkdown(md);
		expect(html).toContain(
			'<img src="https://cdn.example/emotes/pog.png" alt=":pog:" loading="lazy" class="emote" />'
		);
		expect(html).toContain('href="/forum/thread/12"');
		expect(html).toContain('href="/inventory?item=7"');
		expect(html).toContain("<code>:pog:</code>");
		expect(html).toContain(":nope:");
		expect(await renderMarkdownWithTokens(md)).toBe(html);
	});

	test("strips classes users write themselves", () => {
		const html = renderContentMarkdown('![x](https://a.example/x.png "t")');
		expect(html).not.toContain("emote");
	});
});
