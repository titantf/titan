import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";

import {
	coverOf,
	MODES,
	mapPictureUrl,
	modeCover,
	modeOf,
	thumbnailsByMap,
} from "@/components/servers/modes";
import { server } from "./server-fixtures";

describe("modeOf", () => {
	test("the map prefix names the mode", () => {
		expect(modeOf(server(1, { map: "pl_badwater" })).key).toBe("payload");
		expect(modeOf(server(1, { map: "plr_hightower" })).key).toBe("payload");
		expect(modeOf(server(1, { map: "koth_harvest" })).key).toBe("koth");
		expect(modeOf(server(1, { map: "tfdb_spacebox" })).key).toBe("dodgeball");
		expect(modeOf(server(1, { map: "ba_jail_alcatraz" })).key).toBe(
			"jailbreak"
		);
		expect(modeOf(server(1, { map: "vsh_military_area" })).key).toBe("freak");
		expect(modeOf(server(1, { map: "dr_overgrown" })).key).toBe("deathrun");
		expect(modeOf(server(1, { map: "vsh_dr_office_v2" })).key).toBe("deathrun");
		expect(modeOf(server(1, { map: "slender_forest" })).key).toBe("slender");
		expect(modeOf(server(1, { map: "zf_farm" })).key).toBe("zombie");
		expect(modeOf(server(1, { map: "trade_plaza" })).key).toBe("chill");
		expect(modeOf(server(1, { map: "idle_ytpmv" })).key).toBe("idle");
	});

	test("the idle server is Idle on any map", () => {
		const idle = server(1, { map: "achievement_engineer", tags: ["idle"] });
		expect(modeOf(idle).label).toBe("Idle");
	});

	test("anything else is Classic", () => {
		expect(modeOf(server(1, { map: "cp_dustbowl" })).key).toBe("classic");
		expect(modeOf(server(1, { map: "ctf_2fort" })).key).toBe("classic");
		expect(modeOf(server(1, { offline: true })).key).toBe("classic");
	});

	test("staff tags win over the map, in any case", () => {
		expect(
			modeOf(server(1, { map: "cp_dustbowl", tags: ["Dodgeball", "New"] })).key
		).toBe("dodgeball");
		expect(modeOf(server(1, { offline: true, tags: ["VSH"] })).key).toBe(
			"freak"
		);
	});

	test("Machine Attacks beats MvM: by tag and by mission", () => {
		expect(
			modeOf(server(1, { map: "mvm_decoy", tags: ["MachineAttacks", "MvM"] }))
				.key
		).toBe("machineattacks");
		expect(
			modeOf(
				server(1, { map: "mvm_decoy", mission: "mvm_decoy_machineattacks" })
			).key
		).toBe("machineattacks");
		expect(modeOf(server(1, { map: "mvm_coaltown" })).key).toBe("mvm");
	});

	test("a tag must match whole: HighPerformance is not a mode", () => {
		expect(
			modeOf(server(1, { map: "koth_harvest", tags: ["HighPerformance"] })).key
		).toBe("koth");
	});
});

describe("covers", () => {
	const thumbs = thumbnailsByMap([
		{ map: "koth_harvest", thumbnailUrl: "https://cdn.example/harvest.jpg" },
		{ map: "pl_upward", thumbnailUrl: "" },
	]);

	test("the map's picture from the database wins", () => {
		expect(coverOf(server(1, { map: "koth_harvest" }), thumbs)).toBe(
			"https://cdn.example/harvest.jpg"
		);
	});

	test("the picture sent with the server needs no lookup", () => {
		const row = server(1, { map: "ctf_2fort" });
		const state = row.state && {
			...row.state,
			mapCover: "https://media.titan.tf/2fort.webp",
		};
		expect(coverOf({ ...row, state })).toBe(
			"https://media.titan.tf/2fort.webp"
		);
	});

	test("a map by name: its cover, else the cover of its mode", () => {
		expect(mapPictureUrl(thumbs, "workshop/koth_harvest.ugc12")).toBe(
			"https://cdn.example/harvest.jpg"
		);
		expect(mapPictureUrl(thumbs, "mvm_rottenburg")).toBe(
			"/servers/covers/mvm.webp"
		);
		expect(mapPictureUrl(thumbs, "cp_dustbowl")).toBe(
			"/servers/covers/classic.webp"
		);
		expect(mapPictureUrl(thumbs, "cp_dustbowl", "chill")).toBe(
			"/servers/covers/chill.webp"
		);
	});

	test("no cover, or an empty one: the mode's cover", () => {
		expect(coverOf(server(1, { map: "pl_upward" }), thumbs)).toBe(
			"/servers/covers/payload.webp"
		);
		expect(coverOf(server(1, { map: "pl_badwater_pro_v12" }), thumbs)).toBe(
			"/servers/covers/payload.webp"
		);
		expect(coverOf(server(1, { offline: true }), thumbs)).toBe(
			"/servers/covers/classic.webp"
		);
	});

	test("every mode has its own cover, and the file is there", () => {
		const files = MODES.map((m) => modeCover(m.key));
		expect(new Set(files).size).toBe(MODES.length);
		for (const file of files) {
			const onDisk = new URL(`../../../public${file}`, import.meta.url);
			expect(existsSync(onDisk)).toBe(true);
		}
	});
});
