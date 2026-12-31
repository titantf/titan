/// <reference types="bun" />

// The row under a map's picture: Join and who is on the map now.
import { describe, expect, test } from "bun:test";

import { server } from "@/components/servers/server-fixtures";
import type { ServerView } from "@/components/servers/types";
import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { MapActions } from "./map-actions";

const html = (servers: ServerView[] | null) =>
	renderWithSwitches(
		<MapActions
			addedAt={null}
			downloadUrl={null}
			map="cp_dustbowl"
			missionsMap={null}
			playersNow={0}
			servers={servers}
			serversNow={0}
			workshopId={null}
		/>,
		null
	);

const NONE = "No server is running this map right now.";

describe("the row under a map's picture", () => {
	test("joins a server on the map and counts its players", () => {
		const row = html([server(1, { people: 3 }), server(2, { people: 5 })]);
		expect(row).toContain('href="steam://connect/sg2.example:27015"');
		expect(row).toContain("8 players playing now");
	});

	test("a full server is full, not missing", () => {
		const row = html([server(1, { people: 24, slots: 24 })]);
		expect(row).toContain("24 players playing now");
		expect(row).toContain("Full right now.");
		expect(row).not.toContain("steam://");
		expect(row).not.toContain(NONE);
	});

	test("says that nobody runs the map only when the list says so", () => {
		expect(html([])).toContain(NONE);
		expect(html(null)).not.toContain(NONE);
	});

	test("does not say that nobody plays when nobody can tell", () => {
		expect(html([])).toContain("No one playing now");
		const row = html(null);
		expect(row).toContain("We cannot tell which servers run this map");
		expect(row).not.toContain("No one playing now");
	});
});
