/// <reference types="bun" />
import { describe, expect, mock, test } from "bun:test";

import type { MenuEntry } from "./context-menu";
import { isAction, tidyEntries } from "./context-menu";
import {
	chatMenuItems,
	customMenuItems,
	navMenuItems,
	packMenuItems,
	serverMenuItems,
} from "./element-menus";
import type { PackView } from "./types";

const noop = () => undefined;
const labels = (entries: readonly MenuEntry[]) =>
	tidyEntries(entries).map((e) => (isAction(e) ? e.label : "---"));
const pick = (entries: readonly MenuEntry[], label: string) => {
	const entry = entries.find((e) => isAction(e) && e.label === label);
	if (!(entry && isAction(entry))) {
		throw new Error(`no ${label}`);
	}
	return entry;
};

describe("serverMenuItems", () => {
	const actions = { connect: noop, copyAddress: noop, toggleFavorite: noop };
	test("a live server: Connect, Copy address, Add to favourites", () => {
		expect(
			labels(serverMenuItems({ favorite: false, live: true }, actions))
		).toEqual(["Connect", "Copy address", "Add to favourites"]);
	});
	test("an offline favourite: no Connect, Remove from favourites", () => {
		expect(
			labels(serverMenuItems({ favorite: true, live: false }, actions))
		).toEqual(["Copy address", "Remove from favourites"]);
	});
	test("rows run the row's own actions", () => {
		const toggleFavorite = mock(noop);
		const entries = serverMenuItems(
			{ favorite: false, live: true },
			{ ...actions, toggleFavorite }
		);
		pick(entries, "Add to favourites").run();
		expect(toggleFavorite).toHaveBeenCalledTimes(1);
	});
});

describe("chatMenuItems", () => {
	test("own message: Copy text only", () => {
		expect(labels(chatMenuItems({ copyText: noop }))).toEqual(["Copy text"]);
	});
	test("someone else's, as staff: View profile and Delete", () => {
		const entries = chatMenuItems({
			copyText: noop,
			delete: noop,
			viewProfile: noop,
		});
		expect(labels(entries)).toEqual([
			"Copy text",
			"View profile",
			"---",
			"Delete message",
		]);
		expect(pick(entries, "Delete message").danger).toBe(true);
	});
});

describe("customMenuItems", () => {
	const actions = { delete: noop, open: noop, toggle: noop };
	test("enabled entry: Disable, Show in folder, Delete", () => {
		expect(labels(customMenuItems({ enabled: true }, actions))).toEqual([
			"Disable",
			"Show in folder",
			"---",
			"Delete",
		]);
	});
	test("a Titan pack (no delete): Enable, Show in folder", () => {
		expect(
			labels(customMenuItems({ enabled: false }, { open: noop, toggle: noop }))
		).toEqual(["Enable", "Show in folder"]);
	});
});

describe("packMenuItems", () => {
	const remote = {
		description: "",
		fileCount: 10,
		key: "maps",
		name: "Maps",
		publishedAt: "2026-12-01T00:00:00Z",
		totalSize: 100,
		treeHash: "b",
		version: "2",
	} as unknown as PackView["remote"];
	const local = {
		fileCount: 10,
		installedAt: 0,
		size: 100,
		treeHash: "a",
		version: "1",
	};
	const actions = {
		cancel: noop,
		install: noop,
		openFolder: noop,
		uninstall: noop,
		verify: noop,
	};
	const idle = { running: false, tf2Found: true };

	test("running: Cancel only", () => {
		expect(
			labels(
				packMenuItems({ local, remote, status: "outdated" }, actions, {
					...idle,
					running: true,
				})
			)
		).toEqual(["Cancel"]);
	});

	test("not installed: Install", () => {
		expect(
			labels(
				packMenuItems(
					{ local: null, remote, status: "not_installed" },
					actions,
					idle
				)
			)
		).toEqual(["Install"]);
	});

	test("outdated: Update, Verify files, Open folder, Uninstall", () => {
		expect(
			labels(
				packMenuItems({ local, remote, status: "outdated" }, actions, idle)
			)
		).toEqual(["Update", "Verify files", "Open folder", "---", "Uninstall"]);
	});

	test("installed and current: no Update", () => {
		expect(
			labels(
				packMenuItems({ local, remote, status: "installed" }, actions, idle)
			)
		).toEqual(["Verify files", "Open folder", "---", "Uninstall"]);
	});

	test("offline or no TF2: nothing that needs the server", () => {
		expect(
			labels(
				packMenuItems(
					{ local, remote: null, status: "installed" },
					actions,
					idle
				)
			)
		).toEqual(["Open folder", "---", "Uninstall"]);
		expect(
			labels(
				packMenuItems({ local, remote, status: "outdated" }, actions, {
					...idle,
					tf2Found: false,
				})
			)
		).toEqual(["Open folder", "---", "Uninstall"]);
		expect(
			labels(
				packMenuItems(
					{ local: null, remote, status: "not_installed" },
					actions,
					{
						...idle,
						tf2Found: false,
					}
				)
			)
		).toEqual([]);
	});
});

describe("navMenuItems", () => {
	const actions = { customise: noop, hide: noop, move: noop };
	const greyed = (entries: readonly MenuEntry[]) =>
		entries.flatMap((e) => (isAction(e) && e.disabled ? [e.label] : []));

	test("Hide, Move up, Move down, Customise sidebar; the rows never jump", () => {
		const middle = navMenuItems({ at: 1, count: 3, locked: false }, actions);
		expect(labels(middle)).toEqual([
			"Hide",
			"Move up",
			"Move down",
			"---",
			"Customise sidebar",
		]);
		expect(greyed(middle)).toEqual([]);
	});

	test("the first item can't move up, the last can't move down", () => {
		expect(
			greyed(navMenuItems({ at: 0, count: 3, locked: false }, actions))
		).toEqual(["Move up"]);
		expect(
			greyed(navMenuItems({ at: 2, count: 3, locked: false }, actions))
		).toEqual(["Move down"]);
	});

	test("Settings and the open page can't be hidden", () => {
		expect(
			greyed(navMenuItems({ at: 1, count: 3, locked: true }, actions))
		).toEqual(["Hide"]);
	});

	test("Move up and down run with their direction", () => {
		const move = mock((_: -1 | 1) => undefined);
		const entries = navMenuItems(
			{ at: 1, count: 3, locked: false },
			{ ...actions, move }
		);
		pick(entries, "Move up").run();
		pick(entries, "Move down").run();
		expect(move.mock.calls).toEqual([[-1], [1]]);
	});
});
