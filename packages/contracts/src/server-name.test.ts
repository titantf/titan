import { describe, expect, test } from "bun:test";

import { cleanServerName } from "./server-name";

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
