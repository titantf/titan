import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { abortable, toResponse } from "./answer";

const answer = (status: number, body = "") => ({
	body,
	contentType: "application/json",
	requestId: "req-1",
	retryAfter: null,
	status,
});

describe("site_api answers as a Response", () => {
	test("status, body and headers carry over, errors included", async () => {
		const ok = toResponse(answer(200, '{"items":[]}'));
		expect(ok.ok).toBe(true);
		expect(await ok.json()).toEqual({ items: [] });
		expect(ok.headers.get("x-request-id")).toBe("req-1");

		const limited = toResponse({
			...answer(429, '{"error":"slow down"}'),
			retryAfter: "3",
		});
		expect(limited.status).toBe(429);
		expect(limited.headers.get("retry-after")).toBe("3");
		expect(await limited.json()).toEqual({ error: "slow down" });
	});

	test("a server fault says so in plain words and keeps its code", async () => {
		const page = toResponse({
			...answer(502, "<html>Bad gateway</html>"),
			contentType: "text/html",
		});
		expect(page.status).toBe(502);
		expect(await page.json()).toEqual({
			error: {
				code: "HTTP_502",
				message:
					"titan.tf has a problem right now. Try again in a few minutes.",
			},
		});
		const known = toResponse(
			answer(500, '{"error":{"code":"INTERNAL","message":"boom at x.ts:1"}}')
		);
		const { error } = (await known.json()) as {
			error: { code: string; message: string };
		};
		expect(error.code).toBe("INTERNAL");
		expect(error.message).not.toContain("x.ts");
	});

	test("an answer without a body has none", async () => {
		const empty = toResponse(answer(204, "ignored"));
		expect(empty.status).toBe(204);
		expect(await empty.text()).toBe("");
	});

	test("a stopped call rejects like fetch", async () => {
		const stop = new AbortController();
		const pending = abortable(new Promise(() => undefined), stop.signal);
		stop.abort();
		await expect(pending).rejects.toBeDefined();
		expect(await abortable(Promise.resolve(1), null)).toBe(1);
	});
});

// site-modules.d.ts stands in for packages/site in the launcher's type check:
// it must say what the real files say.
const MEMBER = /^\s*(\w+)\??:/gmu;
const FEED_PROPS = /export function ActivityFeed\(\{([^}]*)\}/u;
const PROP = /(\w+)(?:\s*=[^,]*)?,/gu;
const DECLARED_PROPS = /ActivityFeed: ComponentType<\{([^}]*)\}/u;
const MARK_PROPS = /export function RoleMark\(\{([^}]*)\}/u;
const DECLARED_MARK = /RoleMark: ComponentType<\{([^}]*)\}/u;
const PICTURE_PROPS = /export function PlayerPicture\(\{([^}]*)\}/u;
const NAV_MODULE =
	/declare module "@hype\/site\/components\/site\/nav-row" \{([\s\S]*?)\n\}/u;
const NAV_EXPORT = /export (?:const|function|type) (\w+)/gu;
const ROW_ICON_PROPS = /export function RowIcon\(\{([^}]*)\}/u;
// `icon: Icon` (a renamed prop) counts as `icon`.
const ROW_ICON_PROP = /(\w+)(?::\s*\w+)?(?:\s*=[^,]*)?,/gu;
const DECLARED_ROW_ICON = /RowIcon: ComponentType<\{([^}]*)\}/u;
const PLACE_PROPS = /export function PlaceList\(\{([^}]*)\}/u;

describe("the launcher's view of packages/site", () => {
	const site = (path: string) =>
		readFileSync(
			new URL(`../../../../packages/site/src/${path}`, import.meta.url),
			"utf8"
		);
	const declared = readFileSync(
		new URL("./site-modules.d.ts", import.meta.url),
		"utf8"
	);
	const membersOf = (source: string, name: string) => {
		const body = source.match(
			new RegExp(`interface ${name} \\{([^}]*)\\}`, "u")
		)?.[1];
		return [...(body ?? "").matchAll(MEMBER)].map((m) => m[1]).sort();
	};

	test("Platform has the same members", () => {
		const real = membersOf(site("lib/platform.ts"), "Platform");
		expect(real.length).toBeGreaterThan(0);
		expect(membersOf(declared, "Platform")).toEqual(real);
	});

	test("the feed's props are the ones declared", () => {
		const feed = site("components/social/feed.tsx");
		const props = feed.match(FEED_PROPS)?.[1] ?? "";
		const real = [...props.matchAll(PROP)]
			.map((m) => m[1])
			.filter((name) => name !== "initial")
			.sort();
		const mine = declared.match(DECLARED_PROPS);
		expect(membersOf(`interface X {${mine?.[1]}}`, "X")).toEqual(real);
	});

	test("the nav row pieces the sidebar draws are the ones declared (#1137)", () => {
		const row = site("components/site/nav-row.tsx");
		const mine = declared.match(NAV_MODULE)?.[1] ?? "";
		const names = [...mine.matchAll(NAV_EXPORT)].map((m) => m[1]).sort();
		expect(names).toEqual([
			"FOCUS",
			"ICON_BOX",
			"Mode",
			"PageDot",
			"RowCount",
			"RowIcon",
			"countWords",
			"pageTone",
			"rowClass",
		]);
		for (const name of names) {
			expect(row).toMatch(
				new RegExp(`export (?:const|function|type) ${name}\\b`, "u")
			);
		}
		const props = row.match(ROW_ICON_PROPS)?.[1] ?? "";
		const real = [...props.matchAll(ROW_ICON_PROP)].map((m) => m[1]).sort();
		const typed = mine.match(DECLARED_ROW_ICON);
		expect(membersOf(`interface X {${typed?.[1]}}`, "X")).toEqual(real);
	});

	test("the place list's props are the ones declared", () => {
		const list = site("components/site/place-list.tsx");
		const props = list.match(PLACE_PROPS)?.[1] ?? "";
		const real = [...props.matchAll(PROP)].map((m) => m[1]).sort();
		expect(real).toContain("onMove");
		expect(membersOf(declared, "PlaceListProps")).toEqual(real);
	});

	test("the player picture takes what the launcher gives it (#1604)", () => {
		const picture = site("components/player/player-picture.tsx");
		const real = membersOf(picture, "PicturePlayer");
		expect(real).toContain("flair");
		expect(membersOf(declared, "PicturePlayer")).toEqual(real);
		const props = picture.match(PICTURE_PROPS)?.[1] ?? "";
		const names = [...props.matchAll(PROP)].map((m) => m[1]);
		for (const name of ["className", "fallback", "player"]) {
			expect(names).toContain(name);
		}
		expect(site("components/flair/flair-owner.ts")).toContain(
			"export function othersOffRule("
		);
	});

	test("the role mark's props are the ones declared", () => {
		const mark = site("components/social/role-mark.tsx");
		const props = mark.match(MARK_PROPS)?.[1] ?? "";
		const real = [...props.matchAll(PROP)].map((m) => m[1]).sort();
		expect(real).toEqual(["className", "kind", "label"]);
		const mine = declared.match(DECLARED_MARK);
		expect(membersOf(`interface X {${mine?.[1]}}`, "X")).toEqual(real);
	});
});
