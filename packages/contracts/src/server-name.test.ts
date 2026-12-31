import { describe, expect, test } from "bun:test";

import {
	cleanServerName,
	placedServerName,
	serverNameParts,
} from "./server-name";

describe("cleanServerName", () => {
	test("drops the network's name and region, in any case", () => {
		for (const [raw, name] of [
			["titan.tf HK | MvM x1000", "MvM x1000"],
			["titan.tf VA | x1000", "x1000"],
			["titan.tf DE | MvM x1000", "MvM x1000"],
			["Titan.TF | VA | Hub", "Hub"],
			["Titan.TF | MY | Hub", "Hub"],
			["Titan.TF | [DE] | Hub", "Hub"],
			["titan.tf HK - Fortress Royale", "Fortress Royale"],
			["Titan.TF [SG-1] | Machine Attacks ►", "Machine Attacks"],
			["Titan.TF | EU | Hub", "Hub"],
			["✦ Titan.TF ✦ | Hub", "Hub"],
			["WINNER.TF EU | Dustbowl", "Dustbowl"],
			["Attack on Teufort Official Server - Hub | AOT", "Hub / AOT"],
		] as const) {
			expect(cleanServerName(raw)).toBe(name);
		}
	});

	test("a boost level in the name changes neither name nor place (#6311)", () => {
		for (const [plain, boosted] of [
			["titan.tf MY | x1000", "titan.tf MY Level 3 | x1000"],
			["titan.tf HK 2 | MvM x1000", "titan.tf HK 2 Level 1 | MvM x1000"],
			["titan.tf | Idle", "titan.tf Level 2 | Idle"],
		] as const) {
			expect(serverNameParts(boosted)).toEqual(serverNameParts(plain));
			expect(placedServerName(boosted)).toBe(placedServerName(plain));
		}
	});

	test("keeps all of the server's own name", () => {
		expect(cleanServerName("titan.tf HK | Boss Fight - Hard")).toBe(
			"Boss Fight - Hard"
		);
		expect(cleanServerName("titan.tf HK | x1000 | No crits")).toBe(
			"x1000 | No crits"
		);
		expect(cleanServerName("Highlander - 9v9 | US")).toBe(
			"Highlander - 9v9 | US"
		);
	});

	test("is never empty for a server with a hostname, and stable", () => {
		expect(cleanServerName("titan.tf HK |")).toBe("titan.tf HK |");
		expect(cleanServerName("titan.tf")).toBe("titan.tf");
		expect(cleanServerName("sg.hub.titan.tf:27015")).toBe(
			"sg.hub.titan.tf:27015"
		);
		expect(cleanServerName("")).toBe("");
		expect(cleanServerName(cleanServerName("titan.tf HK | x1000"))).toBe(
			"x1000"
		);
	});
});

describe("serverNameParts", () => {
	test("the place and the name apart; no place is empty", () => {
		expect(serverNameParts("titan.tf HK | x1000")).toEqual({
			name: "x1000",
			place: "HK",
		});
		expect(serverNameParts("titan.tf | TTT")).toEqual({
			name: "TTT",
			place: "",
		});
		expect(serverNameParts("Dodgeball 1")).toEqual({
			name: "Dodgeball 1",
			place: "",
		});
	});
});

describe("placedServerName", () => {
	test("puts the place in front, as the server list does", () => {
		for (const [raw, name] of [
			["titan.tf MY | MvM", "[MY] MvM"],
			["titan.tf HK | x1000", "[HK] x1000"],
			["Titan.TF | VA | Hub", "[VA] Hub"],
			["Titan.TF [SG-1] | Machine Attacks ►", "[SG] Machine Attacks"],
		] as const) {
			expect(placedServerName(raw)).toBe(name);
			expect(placedServerName(name)).toBe(name);
		}
	});

	test("a name without a place stays as it is", () => {
		for (const name of ["Dodgeball 1", "[HK] x1000", "titan.tf", ""]) {
			expect(placedServerName(name)).toBe(name);
		}
		expect(placedServerName("Titan.tf | Hub")).toBe("Hub");
		expect(placedServerName("titan.tf | TTT")).toBe("TTT");
	});
});
