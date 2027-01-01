import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { abortable, toResponse } from "./answer";

const answer = (status: number, body = "") => ({
	body,
	cacheControl: "private, no-store",
	contentType: "application/json",
	date: "Sun, 27 Dec 2026 06:40:00 GMT",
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
		// The site learns titan.tf's time from these two.
		expect(ok.headers.get("cache-control")).toBe("private, no-store");
		expect(ok.headers.get("date")).toBe("Sun, 27 Dec 2026 06:40:00 GMT");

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
// `composer: Box = Composer` (a renamed prop) counts as `composer`.
const PROP = /(\w+)(?::\s*\w+)?(?:\s*=[^,]*)?,/gu;
const DECLARED_PROPS = /ActivityFeed: ComponentType<\{([^}]*)\}/u;
const MARK_PROPS = /export function RoleMark\(\{([^}]*)\}/u;
const DECLARED_MARK = /RoleMark: ComponentType<\{([^}]*)\}/u;
const NAME_MARKS_PROPS = /export function PlayerMarks\(\{([^}]*)\}/u;
const DECLARED_NAME_MARKS = /PlayerMarks: ComponentType<\{([^}]*)\}/u;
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
	const declared = ["chat-modules", "party-modules", "site-modules"]
		.map((name) =>
			readFileSync(new URL(`./${name}.d.ts`, import.meta.url), "utf8")
		)
		.join("\n");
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

	test("the player card and its link are there (#1834)", () => {
		const hover = site("components/social/profile-hover.tsx");
		expect(hover).toContain("export function ProfileHoverCard()");
		expect(hover).toContain("export function PlayerLink({");
		expect(hover).toContain("\tsteamId: string;");
	});

	test("the servers' rows in Chat are the ones declared (#2036)", () => {
		for (const [path, name] of [
			["channel-avatar", "ChannelAvatar"],
			["channel-row", "ChannelRow"],
		]) {
			const props =
				site(`components/chat/${path}.tsx`).match(
					new RegExp(`export function ${name}\\(\\{([^}]*)\\}`, "u")
				)?.[1] ?? "";
			const real = [...props.matchAll(PROP)].map((m) => m[1]).sort();
			expect(real).toContain("channel");
			const mine = declared.match(
				new RegExp(`${name}: ComponentType<\\{([^}]*)\\}`, "u")
			);
			expect(membersOf(`interface X {${mine?.[1]}}`, "X")).toEqual(real);
		}
		const lasts = site("components/chat/use-lasts.ts");
		expect(membersOf(declared, "LastsHandlers")).toEqual(
			membersOf(lasts, "LastsHandlers")
		);
		for (const [path, start] of [
			["components/chat/channel-last.ts", "export const withLasts = ("],
			["components/chat/chat-drafts.ts", "export const EMPTY_DRAFT: ChatDraft"],
			["components/chat/chat-drafts.ts", "export const draftKey = ("],
			["components/chat/chat-drafts.ts", "export const allDrafts = ("],
			["components/chat/chat-drafts.ts", "export function putDrafts("],
			["components/chat/chat-drafts.ts", "export function watchDrafts("],
			[
				"components/chat/chat-drafts.ts",
				"export function useChatDraft(key: string) {",
			],
			["components/chat/use-lasts.ts", "export function useLasts(): {"],
			["components/servers/modes.ts", "export const modeCover = ("],
			["components/servers/modes.ts", "export function modeOf(server: "],
			["hooks/use-rendered.ts", "export function useRendered("],
		] as const) {
			expect(site(path)).toContain(start);
		}
	});

	test("a name in Chat takes what the launcher gives it", () => {
		const name = site("components/flair/player-name.tsx");
		const real = membersOf(name, "PlayerNameProps");
		expect(real).toContain("nameColor");
		expect(membersOf(declared, "PlayerNameProps")).toEqual(real);
		expect(name).toContain("export function PlayerName({");
		for (const prop of ["birthday?: boolean;", "title?: TitleRef | null;"]) {
			expect(name).toContain(prop);
			expect(declared).toContain(prop);
		}
		expect(site("lib/name-color.ts")).toContain(
			"export function nameColorStyle("
		);
	});

	test("the role mark's props are the ones declared", () => {
		const mark = site("components/social/role-mark.tsx");
		const props = mark.match(MARK_PROPS)?.[1] ?? "";
		const real = [...props.matchAll(PROP)].map((m) => m[1]).sort();
		expect(real).toEqual(["className", "kind", "tip"]);
		const mine = declared.match(DECLARED_MARK);
		expect(membersOf(`interface X {${mine?.[1]}}`, "X")).toEqual(real);
	});

	test("a name's set of role marks is the one declared (#1502)", () => {
		const mark = site("components/social/role-mark.tsx");
		expect(mark).toContain(
			"export function RoleMarks({\n\tclassName,\n\tplayer,\n}"
		);
		expect(membersOf(mark, "RoleMarkPlayer")).toEqual(["badge", "plus"]);
		expect(membersOf(declared, "RoleMarkPlayer")).toEqual(["badge", "plus"]);
	});

	test("the HUD builder's parts are the ones declared (#584)", () => {
		const builder = site("components/tf2/hud/hud-builder.tsx");
		for (const name of [
			"FinishedHud",
			"HudBuilderProps",
			"HudToOpen",
			"LastStep",
			"OpenFont",
		]) {
			const real = membersOf(builder, name);
			expect(real.length).toBeGreaterThan(0);
			expect(membersOf(declared, name)).toEqual(real);
		}
		const fonts = site("components/tf2/hud/use-font-files.ts");
		expect(membersOf(declared, "FontFiles")).toEqual(
			membersOf(fonts, "FontFiles")
		);
		const functions = {
			"components/tf2/hud/hud-builder.tsx": ["HudBuilder"],
			"components/tf2/hud/preset-cards.tsx": ["HudStarts"],
			"lib/tf2/hud/font-files.ts": ["checkFontBytes"],
			"lib/tf2/hud/install-notes.ts": ["layoutNotes"],
			"lib/tf2/hud/layout-file.ts": [
				"layoutFileName",
				"layoutText",
				"readLayout",
			],
			"lib/tf2/hud/look.ts": ["fontName"],
		};
		for (const [path, names] of Object.entries(functions)) {
			for (const name of names) {
				expect(site(path)).toContain(`export function ${name}(`);
			}
		}
	});

	test("the Storm card's and bar's props are the ones declared", () => {
		for (const [path, name, look] of [
			["next-storm", "NextStorm", "STORM_ACTION"],
			["storm-banner", "StormBanner", "STORM_BANNER_ACTION"],
		]) {
			const source = site(`components/storms/${path}.tsx`);
			const props =
				source.match(
					new RegExp(`export function ${name}\\(\\{([^}]*)\\}`, "u")
				)?.[1] ?? "";
			const real = [...props.matchAll(PROP)].map((m) => m[1]).sort();
			expect(real).toContain("action");
			const mine = declared.match(
				new RegExp(`${name}: ComponentType<\\{([^}]*)\\}`, "u")
			);
			expect(membersOf(`interface X {${mine?.[1]}}`, "X")).toEqual(real);
			expect(source).toContain(`export const ${look} =`);
			expect(declared).toContain(`export const ${look}: string;`);
		}
	});

	test("the name marks' props are the ones declared (#766)", () => {
		const marks = site("components/social/player-marks.tsx");
		const props = marks.match(NAME_MARKS_PROPS)?.[1] ?? "";
		const real = [...props.matchAll(PROP)].map((m) => m[1]).sort();
		expect(real).toContain("player");
		const mine = declared.match(DECLARED_NAME_MARKS);
		expect(membersOf(`interface X {${mine?.[1]}}`, "X")).toEqual(real);
	});
});
