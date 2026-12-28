// `Me.playing` (#758): the launcher's "Playing on" line, read from the game
// session's status the same way the profile's presence panel reads it.
import { describe, expect, test } from "bun:test";

import { playingOf } from "./playing";

describe("playingOf", () => {
	test("a server status is the server played on", () => {
		expect(
			playingOf({ serverIp: "1.2.3.4:27015", status: "SG - Titan #1" })
		).toEqual({ address: "1.2.3.4:27015", country: "SG", server: "Titan #1" });
	});

	test("a hostname is its place and the server's own name (#3429)", () => {
		const on = (status: string) => {
			const playing = playingOf({ serverIp: "1.2.3.4:27015", status });
			return [playing?.country, playing?.server];
		};
		expect(on("titan.tf HK | x1000")).toEqual(["HK", "x1000"]);
		expect(on("titan.tf | TTT")).toEqual(["", "TTT"]);
		expect(on("Dodgeball 1")).toEqual(["", "Dodgeball 1"]);
	});

	test("web, last-seen time or no status is not playing", () => {
		expect(playingOf({ lastSeenWebAt: new Date(), status: "Web" })).toBeNull();
		expect(playingOf({ status: "1600000000" })).toBeNull();
		expect(playingOf({ status: "" })).toBeNull();
	});
});
