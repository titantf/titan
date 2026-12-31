/// <reference types="bun" />

// What a row says and opens while its server is full, down or unknown.
import { describe, expect, test } from "bun:test";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { toRows } from "./browser-model";
import { player, type ServerOptions, server } from "./server-fixtures";
import { ServerRow } from "./server-row";
import { nobodyText, noWayIn } from "./server-status";

const FULL: ServerOptions = { people: 24, slots: 24 };

const html = (
	over: ServerOptions,
	props: { onPick?: () => void; statusKnown?: boolean } = {}
) =>
	toRows([server(1, over)], new Map())
		.map((row) =>
			renderWithSwitches(<ServerRow row={row} statusKnown {...props} />, null)
		)
		.join("");

describe("Join on a row", () => {
	test("opens the server while there is a seat", () => {
		const row = html({ people: 23, slots: 24 });
		expect(row).toContain('href="steam://');
		expect(row).toContain('aria-label="Join, ');
	});

	test("says Full, and opens nothing, with every seat taken", () => {
		const row = html(FULL);
		expect(row).toContain('aria-label="Full, ');
		expect(row).not.toContain("steam://");
	});

	test("says Down on a server that is down", () => {
		const row = html({ offline: true });
		expect(row).toContain('aria-label="Down, ');
		expect(row).toContain("Offline");
		expect(row).not.toContain("steam://");
	});

	test("stays while the status is unknown: the server may be up", () => {
		const row = html({ offline: true }, { statusKnown: false });
		expect(row).toContain('href="steam://');
		expect(row).toContain("Status unknown");
		expect(row).not.toContain("Offline");
	});
});

describe("the place of a server", () => {
	test("is a flag, with the place in words for its hint", () => {
		const row = html({ code: "MY" });
		expect(row).toContain('src="/flags/my.svg"');
		expect(row).toContain('aria-label="Kuala Lumpur, Malaysia, server ');
		expect(row).not.toContain(">MY<");
	});

	test("in Virginia is the US flag", () => {
		expect(html({ code: "VA" })).toContain('src="/flags/us.svg"');
	});
});

describe("the round status", () => {
	const inSetup = (tags: string[]) => {
		const { state } = server(1);
		return html({ state: state && { ...state, status: "Setup" }, tags });
	};

	test("shows on a server that plays rounds", () => {
		expect(inSetup([])).toContain(" · Setup");
	});

	test("does not show on an idle server", () => {
		expect(inSetup(["idle"])).not.toContain("Setup");
	});
});

describe("the mission", () => {
	const playing = (mapName: string, missionName: string) => {
		const { state } = server(1);
		return html({
			state: state && {
				...state,
				mapName,
				mission: "adv_default",
				missionName,
			},
		});
	};

	test("follows the map", () => {
		expect(playing("Decoy", "Ambush")).toContain(" · Ambush");
	});

	test("does not repeat the name of the map", () => {
		const name = "Machine Attacks Episode 5";
		expect(playing(name, name)).not.toContain(` · ${name}`);
	});
});

describe("noWayIn", () => {
	const known = { statusKnown: true, steamId: null };

	test("a player who is joining takes the last seat", () => {
		const last = server(1, { connecting: 1, people: 23, slots: 24 });
		expect(noWayIn(last, known)).toBe("Full");
	});

	test("the way back in stays open for a player of the full server", () => {
		const mine = server(1, { ...FULL, players: [player("7")] });
		expect(noWayIn(mine, { statusKnown: true, steamId: "7" })).toBeNull();
		expect(noWayIn(mine, { statusKnown: true, steamId: "8" })).toBe("Full");
	});
});

describe("the empty player table of a server's page", () => {
	test("says why it is empty", () => {
		expect(nobodyText(null, true)).toBe("This server is offline.");
		expect(nobodyText(null, false)).toContain("not known");
		expect(nobodyText({ players: 0 }, true)).toContain("Nobody is on");
		expect(nobodyText({ players: 2 }, true)).toContain("No registered");
	});
});

describe("the name in the Play page's list", () => {
	const onPick = () => undefined;
	/** Links to the server's page; the arrow at the end of the row is one. */
	const links = (row: string) =>
		row.split(`href="/servers/${server(1).serverId}"`).length - 1;

	test("puts a server that is up on the stage", () => {
		expect(links(html({}, { onPick }))).toBe(1);
	});

	test("opens the page of one that is down: the stage has no place for it", () => {
		expect(links(html({ offline: true }, { onPick }))).toBe(2);
	});
});
