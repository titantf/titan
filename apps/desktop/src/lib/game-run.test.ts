import { expect, test } from "bun:test";

import {
	gameStatusText,
	hasStopped,
	idleBlock,
	idleWaits,
	stopTip,
} from "./game-run";

const install = {
	customDir: "",
	gameDir: "",
	patchVersion: "9530000" as string | null,
	source: "auto" as const,
	tfDir: "",
};

test("PLAY's tooltip says where TF2 stands", () => {
	expect(gameStatusText(undefined)).toBe("Detecting TF2…");
	expect(gameStatusText({ install: null })).toBe("TF2 not found");
	expect(gameStatusText({ install })).toBe("TF2 · patch 9530000");
	expect(gameStatusText({ install: { ...install, patchVersion: null } })).toBe(
		"TF2 found"
	);
});

test("Stop is done when TF2 has closed, or was the player's own", () => {
	const run = { canStop: true, idle: null, running: true };
	expect(hasStopped(false, run)).toBe(false);
	expect(hasStopped(false, { ...run, running: false })).toBe(true);
	expect(hasStopped(true, { ...run, idle: "running" })).toBe(false);
	expect(hasStopped(true, run)).toBe(true);
	// A start that Steam never made a TF2 of.
	expect(hasStopped(false, { ...run, idle: "late", running: false })).toBe(
		false
	);
});

test("Play and Join are off only while Steam holds Idle mode's start", () => {
	expect(idleBlock("starting")).toBe("Stop Idle mode first");
	expect(idleWaits("starting") && idleWaits("late")).toBe(true);
	expect(idleWaits("joining") || idleWaits(null)).toBe(false);
	expect(idleBlock("late")).toBe("Stop Idle mode first");
	for (const idle of [undefined, null, "joining", "running", "left"] as const) {
		expect(idleBlock(idle)).toBeUndefined();
	}
});

test("Stop says what it does to TF2", () => {
	expect(stopTip({ idle: null })).toBe("Closes TF2, like its X");
	expect(stopTip({ idle: "running", kept: false })).toBe("Stops Idle mode");
	expect(stopTip({ idle: "running", kept: true })).toBe(
		"Stops Idle mode. TF2 stays open."
	);
});
