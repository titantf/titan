/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import type { NavLayout } from "@hype/contracts/nav-layout";

import {
	afterSave,
	arrangeWidgets,
	DEFAULT_HOME_WIDGETS,
	HOME_EVENT_WIDGETS,
	HOME_WIDGET_IDS,
	HOME_WIDGETS_SECTION,
	isDefaultWidgets,
	moveWidget,
	newerLayout,
	resetWidgets,
	toggleWidget,
} from "./home-widgets";

const T0 = new Date("2026-12-19T00:00:00.000Z");
const T1 = new Date("2026-12-19T00:00:01.000Z");

const saved = (order: string[], hidden: string[] = []): NavLayout => ({
	sections: [{ hidden, id: HOME_WIDGETS_SECTION, order }],
	updatedAt: T0.toISOString(),
	version: 1,
});

describe("arrangeWidgets", () => {
	test("no save is the default set, in its order", () => {
		const { all, shown } = arrangeWidgets(null);
		expect(shown).toEqual([...DEFAULT_HOME_WIDGETS]);
		expect(all).toEqual([...HOME_WIDGET_IDS]);
		expect(isDefaultWidgets(null)).toBe(true);
	});

	test("every widget shows by default, the chat, Quick access, then the event cards", () => {
		const { hidden, shown } = arrangeWidgets(null);
		expect(hidden).toEqual([]);
		expect(shown).toEqual([...HOME_WIDGET_IDS]);
		expect(shown[0]).toBe("chat");
		expect(shown[1]).toBe("quick");
		expect(shown.slice(2, 7)).toEqual([
			"hunt",
			"santa",
			"season",
			"advent",
			"community",
		]);
		expect(shown.slice(2, 7)).toEqual([...HOME_EVENT_WIDGETS]);
		expect(shown as string[]).not.toContain("boss");
	});

	test("a reset goes back to the chat, Quick access and the event cards", () => {
		expect(arrangeWidgets(resetWidgets(T1)).all.slice(0, 3)).toEqual([
			"chat",
			"quick",
			"hunt",
		]);
	});

	test("a save from before Quick access gets it right below the chat, shown (#2049)", () => {
		const before = HOME_WIDGET_IDS.filter((id) => id !== "quick").reverse();
		const { all, hidden, shown } = arrangeWidgets(saved(before, ["farm"]));
		expect(all.filter((id) => id !== "quick")).toEqual(before);
		expect(all.indexOf("quick")).toBe(all.indexOf("chat") + 1);
		expect(shown).toContain("quick");
		expect(hidden).toEqual(["farm"]);
		// A hidden chat does not take it along.
		const noChat = arrangeWidgets(saved(before, ["chat"]));
		expect(noChat.all.indexOf("quick")).toBe(noChat.all.indexOf("chat") + 1);
		expect(noChat.shown).toContain("quick");
	});

	test("a player can hide Quick access or move it, and it stays so (#2049)", () => {
		const off = toggleWidget(null, "quick", T0);
		expect(arrangeWidgets(off).hidden).toEqual(["quick"]);
		const down = moveWidget(null, "quick", 4, T0);
		expect(arrangeWidgets(down).all.indexOf("quick")).toBe(4);
	});

	test("a save from before the chat was a widget gets it first, shown (#1334)", () => {
		const before = HOME_WIDGET_IDS.filter(
			(id) => id !== "chat" && id !== "quick"
		).reverse();
		const { all, hidden, shown } = arrangeWidgets(saved(before, ["farm"]));
		expect(all).toEqual(["chat", "quick", ...before]);
		expect(shown[0]).toBe("chat");
		expect(hidden).toEqual(["farm"]);
	});

	test("a player can hide the chat or move it down", () => {
		const off = toggleWidget(null, "chat", T0);
		expect(arrangeWidgets(off).shown).not.toContain("chat");
		const down = moveWidget(null, "chat", 3, T0);
		expect(arrangeWidgets(down).all.indexOf("chat")).toBe(3);
	});

	test("a player who reordered keeps their order", () => {
		const mine = [...HOME_WIDGET_IDS].reverse();
		expect(arrangeWidgets(saved(mine)).all).toEqual(mine);
	});

	test("a save made before the new top group gets the Legend Hunt where the Boss fight was", () => {
		// The default order of 19 Dec, saved by a player who hid one widget.
		const before = [
			"santa",
			"season",
			"hunt",
			"advent",
			"events",
			"servers",
			"supply",
			"tracked",
			"countdown",
			"friends",
			"drops",
			"farm",
			"boss",
			"guild",
			"titles",
			"news",
			"renown",
		];
		const { all, hidden } = arrangeWidgets(saved(before, ["farm"]));
		expect(all as string[]).toEqual([
			"chat",
			"quick",
			...before
				.filter((id) => id !== "countdown" && id !== "hunt")
				.map((id) => (id === "boss" ? "hunt" : id))
				// New since that save: the community contract after the advent
				// calendar (#1407), the map of the week after the servers (#377).
				.flatMap((id) => (id === "advent" ? [id, "community"] : [id]))
				.flatMap((id) => (id === "servers" ? [id, "mapweek"] : [id])),
		]);
		expect(all.indexOf("hunt")).toBe(all.indexOf("farm") + 1);
		expect(hidden).toEqual(["farm"]);
	});

	test("the Season countdown card is gone, also from a save that names it", () => {
		expect(arrangeWidgets(null).all).not.toContain("countdown");
		const layout = saved(
			["events", "countdown", "season", "boss"],
			["countdown"]
		);
		const { all, hidden, shown } = arrangeWidgets(layout);
		expect(all).not.toContain("countdown");
		expect(hidden).toEqual([]);
		expect(shown).toHaveLength(HOME_WIDGET_IDS.length);
		expect(all.indexOf("santa")).toBe(all.indexOf("season") - 1);
		expect(all.indexOf("hunt")).toBeGreaterThan(all.indexOf("season"));
		// An edit keeps the retired id in the save, still hidden.
		const next = toggleWidget(layout, "events", T1);
		expect(next.sections[0]?.order).toContain("countdown");
		expect(next.sections[0]?.hidden).toContain("countdown");
	});

	test("a save from before the new cards keeps its order and gains them", () => {
		// The widgets of the first release, the season moved last, two hidden.
		const before = [
			"events",
			"servers",
			"supply",
			"tracked",
			"countdown",
			"friends",
			"drops",
			"farm",
			"boss",
			"guild",
			"titles",
			"news",
			"renown",
			"season",
		];
		const { all, hidden, shown } = arrangeWidgets(
			saved(before, ["farm", "titles"])
		);
		const merged = before
			.filter((id) => id !== "countdown")
			.map((id) => (id === "boss" ? "hunt" : id));
		expect((all as string[]).filter((id) => merged.includes(id))).toEqual(
			merged
		);
		expect(all.slice(-2)).toEqual(["santa", "season"]);
		// The advent calendar goes after the hunt, now where the Boss fight was.
		expect(all.indexOf("advent")).toBe(all.indexOf("hunt") + 1);
		expect(shown).toContain("santa");
		expect(shown).toContain("hunt");
		expect(shown).toContain("advent");
		expect(hidden).toEqual(["farm", "titles"]);
	});

	test("a saved order and hidden list win over the defaults", () => {
		const layout = saved([...HOME_WIDGET_IDS].reverse(), ["events", "servers"]);
		const { all, shown } = arrangeWidgets(layout);
		expect(all[0]).toBe("renown");
		expect(shown).toContain("farm");
		expect(shown).not.toContain("events");
		expect(isDefaultWidgets(layout)).toBe(false);
	});

	test("a widget the save does not have yet goes to its default spot, shown", () => {
		const older = HOME_WIDGET_IDS.filter((id) => id !== "renown");
		const { all, hidden, shown } = arrangeWidgets(saved(older, ["news"]));
		expect(all.at(-1)).toBe("renown");
		expect(shown).toContain("renown");
		expect(hidden).toEqual(["news"]);
	});

	test("a save from before the community contract gains it, shown (#1407)", () => {
		const older = HOME_WIDGET_IDS.filter((id) => id !== "community").reverse();
		const { all, hidden, shown } = arrangeWidgets(saved(older, ["advent"]));
		expect(all.indexOf("community")).toBe(all.indexOf("advent") + 1);
		expect(shown).toContain("community");
		expect(hidden).toEqual(["advent"]);
	});

	test("a save from before the map of the week gains it, shown (#377)", () => {
		const older = HOME_WIDGET_IDS.filter((id) => id !== "mapweek").reverse();
		const { all, hidden, shown } = arrangeWidgets(saved(older, ["servers"]));
		expect(all.indexOf("mapweek")).toBe(all.indexOf("servers") + 1);
		expect(shown).toContain("mapweek");
		expect(hidden).toEqual(["servers"]);
	});

	test("an id this client does not know is kept but not shown", () => {
		const layout = saved(["from-the-future", ...HOME_WIDGET_IDS]);
		expect(arrangeWidgets(layout).all).not.toContain("from-the-future");
		const next = toggleWidget(layout, "farm", T1);
		expect(next.sections[0]?.order[0]).toBe("from-the-future");
	});
});

describe("the Boss fight folds into the Legend Hunt (#1198)", () => {
	const count = (ids: string[], id: string) =>
		ids.filter((x) => x === id).length;

	test("a shown Boss fight becomes the Legend Hunt in its spot, once", () => {
		const layout = saved(["events", "boss", "servers", "hunt", "season"]);
		const { all, shown } = arrangeWidgets(layout);
		expect(all.indexOf("hunt")).toBe(all.indexOf("events") + 1);
		expect(all.indexOf("hunt")).toBeLessThan(all.indexOf("servers"));
		expect(count(all, "hunt")).toBe(1);
		expect(shown).toContain("hunt");
		expect(all as string[]).not.toContain("boss");
	});

	test("a shown Boss fight shows the card even when the hunt was hidden", () => {
		const { hidden, shown } = arrangeWidgets(saved(["boss", "hunt"], ["hunt"]));
		expect(shown).toContain("hunt");
		expect(hidden).toEqual([]);
	});

	test("a hidden Boss fight just goes; the hunt keeps its spot and choice", () => {
		const layout = saved(["hunt", "events", "boss"], ["boss", "hunt"]);
		const { all, hidden } = arrangeWidgets(layout);
		expect(all.indexOf("hunt")).toBeLessThan(all.indexOf("events"));
		expect(hidden).toEqual(["hunt"]);
		expect(all as string[]).not.toContain("boss");
	});

	test("the next save names the hunt once and no Boss fight", () => {
		const next = toggleWidget(saved(["boss", "events", "hunt"]), "events", T1);
		const order = next.sections[0]?.order ?? [];
		expect(order.indexOf("hunt")).toBeLessThan(order.indexOf("events"));
		expect(order).not.toContain("boss");
		expect(count(order, "hunt")).toBe(1);
		expect(next.sections[0]?.hidden).toEqual(["events"]);
	});

	test("a saved old default is the new default", () => {
		// Saved before the chat was a widget (#1334): it comes back first, with
		// Quick access (#2049) below it.
		const old = ["boss", "santa", "season", "hunt", "advent"];
		const rest = HOME_WIDGET_IDS.filter(
			(id) => id !== "chat" && id !== "quick" && !old.includes(id)
		);
		expect(isDefaultWidgets(saved([...old, ...rest]))).toBe(true);
	});
});

describe("edits", () => {
	test("toggle hides a widget and shows it again", () => {
		const off = toggleWidget(null, "hunt", T0);
		expect(arrangeWidgets(off).shown).not.toContain("hunt");
		expect(arrangeWidgets(off).hidden).toEqual(["hunt"]);
		const on = toggleWidget(off, "hunt", T1);
		expect(arrangeWidgets(on).shown).toContain("hunt");
		expect(on.updatedAt).toBe(T1.toISOString());
	});

	test("toggling from the default keeps the default order", () => {
		const off = toggleWidget(null, "farm", T0);
		expect(arrangeWidgets(off).all.slice(0, 7)).toEqual([
			"chat",
			"quick",
			...HOME_EVENT_WIDGETS,
		]);
	});

	test("move puts a widget at an index, up and down", () => {
		const up = moveWidget(null, "advent", 0, T0);
		expect(arrangeWidgets(up).all.slice(0, 3)).toEqual([
			"advent",
			"chat",
			"quick",
		]);
		const down = moveWidget(null, "santa", 4, T0);
		expect(arrangeWidgets(down).all.slice(0, 5)).toEqual([
			"chat",
			"quick",
			"hunt",
			"season",
			"santa",
		]);
		expect(arrangeWidgets(down).shown[4]).toBe("santa");
	});

	test("move out of range or onto itself changes nothing", () => {
		expect(moveWidget(null, "chat", 0, T0)).toBeNull();
		expect(moveWidget(null, "hunt", 99, T0)).toBeNull();
	});

	test("reset is the default set again, with its own time", () => {
		const reset = resetWidgets(T1);
		expect(reset.sections).toEqual([]);
		expect(isDefaultWidgets(reset)).toBe(true);
		expect(newerLayout(saved(["farm"]), reset)).toBe(reset);
	});

	test("newerLayout takes the later save, or whichever is there", () => {
		const a = saved(["farm"]);
		expect(newerLayout(a, null)).toBe(a);
		expect(newerLayout(undefined, a)).toBe(a);
		expect(newerLayout(null, undefined)).toBeNull();
	});
});

describe("the answer to a save", () => {
	/** What the server keeps: the same widgets under its own time. */
	const answer = (sent: NavLayout, at: string): NavLayout => ({
		...structuredClone(sent),
		updatedAt: at,
	});
	const LATER = "2026-12-19T00:00:05.000Z";

	test("an edit made during the save stays, and the next one builds on it", () => {
		const first = toggleWidget(null, "hunt", T0);
		const second = toggleWidget(first, "farm", T1);
		const stored = answer(first, LATER);
		const own = afterSave(second, first, stored);
		const seen = newerLayout(own, stored);
		expect(new Set(arrangeWidgets(seen).hidden)).toEqual(
			new Set(["hunt", "farm"])
		);
		// The second save answers too: its edit is known under its new time.
		const storedToo = answer(second, "2026-12-19T00:00:06.000Z");
		expect(afterSave(own, second, storedToo)).toBe(storedToo);
	});

	test("without a newer edit the stored copy counts, also with a clock ahead", () => {
		const ahead = new Date("2026-12-19T01:00:00.000Z");
		const sent = toggleWidget(null, "hunt", ahead);
		const own = afterSave(sent, sent, answer(sent, T1.toISOString()));
		const otherDevice = { ...saved(["farm"]), updatedAt: LATER };
		expect(newerLayout(own, otherDevice)).toBe(otherDevice);
	});

	test("a late answer to an older save changes nothing", () => {
		const first = toggleWidget(null, "hunt", T0);
		const second = toggleWidget(first, "farm", T1);
		const own = answer(second, LATER);
		expect(afterSave(own, first, answer(first, T1.toISOString()))).toBe(own);
	});
});
