/// <reference types="bun" />
// The calls to action that lead to the server list: the front page (hero,
// live board, last call), the home rail's live block, the contracts hub's
// empty state, the update page's Servers chapter and a map's "Playing this
// map now" panel. While no game server is registered (the `servers` switch
// is off) none of them links to /servers and the blocks about live servers
// are gone; with the switch on they are all back. The landing's reads are
// passed in (LandingReads), so no module is mocked.
import { beforeAll, describe, expect, test } from "bun:test";
import type { ReactNode } from "react";

import { HubEmpty } from "@/components/contracts-hub/hub-states";
import { OpenSection } from "@/components/core/open-section";
import { Landing } from "@/components/landing/landing";
import { LegendsChapter } from "@/components/legends/legends-chapter";
import { CHAPTERS } from "@/components/legends/legends-data";
import { MapServers } from "@/components/map-db/detail/map-servers";
import { ServerTable } from "@/components/servers/server-table";
import type {
	BrowserResponse,
	ServerState,
	ServerView,
} from "@/components/servers/types";
import { HomeRail } from "@/components/social/home-rail";

import {
	allSwitches,
	renderWithSwitches,
} from "./testing/render-with-switches";
import { switchesAnswer } from "./testing/switches-answer";

const OFF = allSwitches(false);
const ON = allSwitches(true);
const SERVERS_HREF = /href="\/servers(\/[^"]*)?"/;

const STATE: ServerState = {
	bots: 0,
	connecting: 0,
	currentWave: 0,
	gameVersion: "8622567",
	hostname: "Titan.TF [SG] | Payload",
	hostnameRaw: "Titan.TF [SG] | Payload",
	locked: false,
	map: "pl_badwater",
	mapName: "Badwater Basin",
	mapSince: null,
	mission: "",
	missionName: "",
	nextMap: null,
	pingId: "",
	players: 12,
	pluginVersion: "1.0.0",
	seeding: false,
	slots: 24,
	smVersion: "1.12",
	status: "",
	totalWaves: 0,
};

const SERVER: ServerView = {
	address: "203.0.113.10:27015",
	alias: "sg1.titan.tf",
	connectUrl: "steam://connect/203.0.113.10:27015",
	countryId: "SG",
	dailyRaid: false,
	featured: false,
	flagId: "sg",
	host: "203.0.113.10",
	id: "64b7f0c2a1b2c3d4e5f60718",
	lastHeartbeatAt: "2026-12-07T00:00:00.000Z",
	live: true,
	nodeId: "64b7f0c2a1b2c3d4e5f60718",
	pingUrl: "",
	players: [],
	playlist: null,
	region: "SEA",
	revision: 1,
	serverId: "64b7f0c2a1b2c3d4e5f60718",
	state: STATE,
	tags: [],
	updatedAt: "2026-12-07T00:00:00.000Z",
};

const BROWSER: BrowserResponse = {
	countries: { SG: 1 },
	dailyRaid: null,
	region: "",
	regions: [{ players: 12, region: "ALL", servers: 1, slots: 24, width: 50 }],
	revision: 1,
	sections: [],
	servers: [SERVER],
	updatedAt: "2026-12-07T00:00:00.000Z",
};

const SERVERS_CHAPTER = CHAPTERS.find((chapter) => chapter.id === "servers");
const TAUNTS_CHAPTER = CHAPTERS.find((chapter) => chapter.id === "taunts");

/** A legends chapter band, rendered with these switches. */
const chapterView = (
	chapter: (typeof CHAPTERS)[number] | undefined,
	switches: typeof OFF
) =>
	chapter
		? renderWithSwitches(
				<LegendsChapter chapter={chapter} flip={false} scene={null} />,
				switches
			)
		: "";

/** The home page's right column, rendered with these switches. */
const railView = (switches: typeof OFF) =>
	renderWithSwitches(
		<HomeRail
			announcements="activity"
			home={null}
			seed={{
				advent: null,
				hunt: null,
				mapWeek: null,
				nowMs: 0,
				panel: null,
				servers: BROWSER,
			}}
			signedIn={false}
		/>,
		switches
	);

/** Every block, rendered with these switches. */
async function views(switches: typeof OFF) {
	// The landing reads the switches on the server too (its chapters), the
	// way the home page passes them: through the site's switches read.
	const api = switchesAnswer();
	api.answer = switches;
	const landing = await Landing({
		reads: {
			home: () => Promise.resolve(null),
			servers: () => Promise.resolve(BROWSER),
			switches: api.read,
		},
	});
	const render = (node: ReactNode) => renderWithSwitches(node, switches);
	return {
		hub: render(<HubEmpty />),
		landing: render(landing),
		legends: chapterView(SERVERS_CHAPTER, switches),
		map: render(<MapServers map="pl_badwater" servers={[SERVER]} />),
		rail: railView(switches),
	};
}

// The rail's widgets are in a chunk of their own (home-panel-chunk.tsx). The
// first render asks for it and draws nothing in its place; once it is loaded,
// every later render has the widgets.
beforeAll(async () => {
	railView(ON);
	await import("@/components/home-widgets/widget-list");
	await new Promise((resolve) => setTimeout(resolve, 0));
});

describe("OpenSection", () => {
	const gate = (switches: typeof OFF | null, fallback?: string) =>
		renderWithSwitches(
			<OpenSection fallback={fallback} href="/servers/boosts">
				<a href="/servers/boosts">Boosts</a>
			</OpenSection>,
			switches
		);

	test("renders its children only while the section is open", () => {
		expect(gate(OFF)).toBe("");
		expect(gate(null)).toBe("");
		expect(gate(OFF, "No server list")).toBe("No server list");
		expect(gate(ON)).toBe('<a href="/servers/boosts">Boosts</a>');
		expect(gate({ ...OFF, servers: true })).toContain("Boosts");
		expect(gate({ ...ON, servers: false })).toBe("");
	});
});

describe("servers switch off", () => {
	test("no call to action links to the server list", async () => {
		expect(SERVERS_CHAPTER?.cta.href).toBe("/servers");
		const all = await views(OFF);
		for (const [name, html] of Object.entries(all)) {
			expect({ name, links: SERVERS_HREF.test(html) }).toEqual({
				links: false,
				name,
			});
		}
	});

	test("the blocks about live servers are gone, the rest stays", async () => {
		const { hub, landing, legends, map, rail } = await views(OFF);
		expect(landing).not.toContain("12 playing now");
		expect(landing).not.toContain("playing right now");
		expect(landing).not.toContain("servers online");
		expect(landing).not.toContain("Pick one from the live list");
		expect(landing).toContain("Join Titan today.");
		expect(landing).not.toContain("start playing today");
		expect(rail).toContain("data-home-widgets");
		expect(rail).not.toContain("12 playing now");
		expect(rail).toContain("Terms");
		expect(map).toBe("");
		expect(hub).toContain("Nothing to track yet");
		expect(legends).toContain("The closest fight wins");
		expect(landing).not.toContain("live server list");
		expect(legends).not.toContain("On the servers page now.");
		expect(legends).not.toContain("Live now");
		expect(legends).toContain("Built into the server list.");
	});

	test("nothing tells anyone to find or join a game server", async () => {
		const { landing } = await views(OFF);
		for (const text of [
			"Start playing now",
			"Find a server",
			"tag field",
			"live server list",
			'id="play"',
			"Chapter 04",
		]) {
			expect({ landing: landing.includes(text), text }).toEqual({
				landing: false,
				text,
			});
		}
		// The other chapters number on from 01.
		expect(landing).toContain("Chapter 01");
		expect(landing).toContain('id="earn"');
		const taunts = chapterView(TAUNTS_CHAPTER, OFF);
		expect(taunts).not.toContain("on a server");
		expect(taunts).toContain("Built into this update&#x27;s game plugins.");
	});
});

describe("servers switch on", () => {
	test("every call to action links to the server list again", async () => {
		const { hub, landing, legends, map, rail } = await views(ON);
		expect(landing).toContain(">Browse servers<");
		expect(landing).toContain("All servers");
		expect(landing).toContain("12 playing now");
		expect(landing).toContain("Pick one from the live list");
		expect(landing.match(/href="\/servers"/g)?.length).toBe(3);
		expect(rail).toContain('href="/servers"');
		expect(rail).toContain("Titan.TF [SG] | Payload");
		expect(hub).toContain('href="/servers"');
		expect(legends).toContain('href="/servers"');
		expect(legends).toContain("On the servers page now.");
		expect(landing).toContain("use the live server list, or enter");
		expect(landing).toContain("Start playing now");
		expect(landing).toContain("Join Titan and start playing today.");
		expect(landing).toContain('id="play"');
		expect(landing).toContain("Chapter 04");
		expect(chapterView(TAUNTS_CHAPTER, ON)).toContain(
			"On every Titan server: type !taunt."
		);
		// The panel's rows load as a chunk of their own (server-table-lazy.tsx).
		expect(map).toContain("Playing this map now");
		expect(
			renderWithSwitches(<ServerTable servers={[SERVER]} />, ON)
		).toContain(`href="/servers/${SERVER.serverId}"`);
	});
});
