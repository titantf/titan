// The Discord post of a call for players.
import { expect, test } from "bun:test";

import { seedMessage } from "./jobs";

const textFor = (name: string) =>
	seedMessage({
		countryId: "SG",
		createdAt: new Date("2026-01-02T03:04:05Z"),
		flagId: "sg",
		ping: {
			currentWave: 0,
			hostname: "Titan.TF [SG] | Machine Attacks",
			map: "pl_badwater",
			mission: "",
			players: 1,
			slots: 24,
			totalWaves: 0,
		},
		requester: { name, steamId: "76561198000004321" },
		roleId: "",
		serverAddress: "203.0.113.7:27015",
		siteUrl: "https://titan.example",
	}).embeds?.[0]?.description ?? "";

test("a name with backticks or line breaks keeps the post in shape", () => {
	const plain = textFor("Bravo");
	expect(plain).toContain("Request By: `Bravo (");
	expect(textFor("Br`avo")).toBe(plain.replace("Bravo", "Br'avo"));
	expect(textFor("Br\navo")).toBe(plain.replace("Bravo", "Br avo"));
});
