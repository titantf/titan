/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	createLinkQueue,
	FALLBACK_PATH,
	type LinkTarget,
	notificationIdOf,
	resolveLink,
	routeForPush,
	splitLink,
	systemLinkTarget,
} from "./deep-links";

const SITE = "https://titan.tf";
const ID = "65f0c0ffee0000000000abcd";
const CID = "65f0c0ffee0000000000beef";
const app = (path: string): LinkTarget => ({ path, type: "app" });

describe("resolveLink — push urls from the server", () => {
	test.each([
		["/trading", "/trades"],
		["/trading/sent", "/trades"],
		["/trading/history", "/trades"],
		// Pushes already on a phone keep the address they were sent with.
		["/trading?view=sent", "/trades"],
		[`/trading/${ID}`, `/trades/${ID}`],
		// trade notifications name the offer after the # (#2467)
		[`/trading#trade-${ID}`, `/trades/${ID}`],
		[`/trading/history#trade-${ID}`, `/trades/${ID}`],
		[`${SITE}/trading#trade-${ID}`, `/trades/${ID}`],
		["/trading#trade-nope", "/trades"],
		[`/inventory/me?inspect=${ID}`, `/inventory/${ID}`],
		["/inventory/me", "/inventory"],
		[`/market/${ID}`, `/market/item/${ID}`],
		["/casino/giveaways/42", "/giveaways/42"],
		["/casino/giveaways", "/giveaways"],
		["/casino/lottery", "/lottery"],
		["/arcade/giveaways/42", "/giveaways/42"],
		["/arcade/giveaways", "/giveaways"],
		["/arcade/lottery", "/lottery"],
		[`/events/${ID}`, `/events/${ID}`],
		[`/servers/${ID}`, `/servers/${ID}`],
		// Overcharge Storm notice (services/storms/notices.ts)
		["/servers", "/servers"],
		["/notifications", "/notifications"],
		["/leaderboards", "/leaderboards"],
		["/leaderboards/career", "/leaderboards"],
		["/dailies", "/progress"],
		["/battlepass/summer-2026", "/progress"],
		["/inventory", "/inventory"],
		// several items at once (services/inventory/found/record.ts FOUND_HREF)
		["/inventory?new=1", "/inventory?new=1"],
		["/market", "/market"],
		[`/forum/thread/${ID}`, `/forum/${ID}`],
		["/forum/thread/4512", "/forum/4512"],
		["/forum/new", "/forum/new"],
		// forum notifications (services/forum/notify.ts threadHref)
		[`/forum/thread/${ID}#comment-${CID}`, `/forum/${ID}?comment=${CID}`],
		[`/forum/thread/${ID}#comment-nope`, `/forum/${ID}`],
		[
			`${SITE}/forum/thread/${ID}#comment-${CID}`,
			`/forum/${ID}?comment=${CID}`,
		],
		[`hype://forum/${ID}?comment=${CID}`, `/forum/${ID}?comment=${CID}`],
		["/", "/"],
	])("%s → %s", (url, path) => {
		expect(resolveLink(url, SITE)).toEqual(app(path));
	});

	test("a part of the Play page the app does not have opens on the website", () => {
		// "Enough players" (services/servers/interested/places.ts joinHref)
		for (const target of [
			"mode:mvm-x1000",
			"mission:mvm_decoy/adv_ambush",
			`server:${ID}`,
		]) {
			const path = `/servers?join=${encodeURIComponent(target)}`;
			expect(resolveLink(path, SITE)).toEqual({ path, type: "web" });
		}
		// party notices (services/servers/party/notices.ts PARTY_HREF)
		expect(resolveLink("/servers#party", SITE)).toEqual({
			path: "/servers#party",
			type: "web",
		});
		expect(resolveLink("/servers?playlist=mvm-x1000", SITE)).toEqual({
			path: "/servers?playlist=mvm-x1000",
			type: "web",
		});
	});

	test("a lottery that is over opens on the website, which has its page", () => {
		// "You have won" (services/casino/lottery.ts), and its older link
		for (const path of [
			"/arcade/lottery/history?q=%2317",
			"/casino/lottery?round=17",
		]) {
			expect(resolveLink(path, SITE)).toEqual({ path, type: "web" });
		}
	});

	test("pages without an app screen open on the website", () => {
		expect(resolveLink("/tickets/12", SITE)).toEqual({
			path: "/tickets/12",
			type: "web",
		});
		expect(resolveLink("/u/76561198000000000?tab=comments", SITE)).toEqual({
			path: "/u/76561198000000000?tab=comments",
			type: "web",
		});
		expect(resolveLink(`/activity/${ID}#comment-${CID}`, SITE)).toEqual({
			path: `/activity/${ID}#comment-${CID}`,
			type: "web",
		});
	});
});

describe("resolveLink — link shapes", () => {
	test("absolute site URLs, app scheme and Expo Go", () => {
		expect(resolveLink(`${SITE}/casino/giveaways/7`, SITE)).toEqual(
			app("/giveaways/7")
		);
		expect(resolveLink("hype://trading", SITE)).toEqual(app("/trades"));
		expect(resolveLink(`hype://events/${ID}`, SITE)).toEqual(
			app(`/events/${ID}`)
		);
		expect(resolveLink("exp://10.0.0.2:8081/--/lottery", SITE)).toEqual(
			app("/lottery")
		);
		expect(resolveLink("/servers/", SITE)).toEqual(app("/servers"));
	});

	test("foreign or unsafe targets fall back to the inbox", () => {
		for (const url of [
			"https://evil.example/trading",
			"//evil.com",
			"javascript:alert(1)",
			"/../../etc",
			"",
		]) {
			expect(resolveLink(url, SITE)).toEqual(app(FALLBACK_PATH));
		}
	});

	test("ids must look like ids", () => {
		expect(resolveLink("/events/not-an-id", SITE).type).toBe("web");
		expect(resolveLink("/servers/123", SITE).type).toBe("web");
	});

	test("splitLink keeps the query", () => {
		expect(splitLink("/casino/lottery?round=3")?.query.get("round")).toBe("3");
	});
});

describe("routeForPush", () => {
	test("uses data.url, else the inbox", () => {
		expect(routeForPush({ type: "trade.received", url: "/trading" })).toEqual(
			app("/trades")
		);
		expect(routeForPush({ type: "summary", url: "/notifications" })).toEqual(
			app("/notifications")
		);
		expect(routeForPush({ type: "x" })).toEqual(app(FALLBACK_PATH));
		expect(routeForPush(null)).toEqual(app(FALLBACK_PATH));
	});

	test("notificationIdOf only returns ObjectIds", () => {
		expect(notificationIdOf({ notificationId: ID })).toBe(ID);
		expect(notificationIdOf({ notificationId: "x" })).toBeNull();
		expect(notificationIdOf({})).toBeNull();
	});
});

describe("systemLinkTarget — hype:// links (native-deep-link-web-paths-dropped)", () => {
	test("app screens open directly", () => {
		expect(systemLinkTarget("hype://trading")).toEqual({
			open: null,
			path: "/trades",
		});
		expect(systemLinkTarget(`hype://events/${ID}`)).toEqual({
			open: null,
			path: `/events/${ID}`,
		});
	});

	test("site pages without a screen open Home plus the page on the web", () => {
		expect(systemLinkTarget("hype://wiki/rules?x=1")).toEqual({
			open: { path: "/wiki/rules?x=1", type: "web" },
			path: "/",
		});
	});

	test("the Steam auth return keeps its screen", () => {
		expect(systemLinkTarget("hype://auth?code=abc")).toEqual({
			open: null,
			path: "/auth",
		});
	});

	test("the queue hands each link over once, to the latest listener", () => {
		const queue = createLinkQueue();
		const target: LinkTarget = { path: "/wiki", type: "web" };
		queue.push(target); // before the app mounted (cold start)
		let calls = 0;
		const off = queue.subscribe(() => {
			calls += 1;
		});
		expect(queue.take()).toEqual([target]);
		expect(queue.take()).toEqual([]);
		queue.push(target);
		expect(calls).toBe(1);
		off();
		queue.push(target);
		expect(calls).toBe(1);
		expect(queue.take()).toEqual([target, target]);
	});
});
