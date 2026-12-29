// What a reload says about each server (titantf/titan#1076).
import { describe, expect, test } from "bun:test";

import { allAnswered, answerLooksBad, serverResult } from "./reload-model";

const COMMANDS = ["sm_reload_translations", "sm plugins reload rocket"];
const item = (id: string, taken: boolean, answer: string | null = null) => ({
	answer,
	id,
	taken,
});
const label = (...items: ReturnType<typeof item>[]) =>
	serverResult(["a", "b"], COMMANDS, items).pill.label;

describe("answerLooksBad", () => {
	test("the server's own words", () => {
		expect(
			answerLooksBad("[SM] Plugin rocket.smx reloaded successfully.")
		).toBe(false);
		expect(answerLooksBad("")).toBe(false);
		expect(answerLooksBad("[SM] Plugin rocket is not loaded.")).toBe(true);
		expect(answerLooksBad('Unknown command "sm_execcfg"')).toBe(true);
		expect(
			answerLooksBad('[SM] Config file "sourcemod/rocket.cfg" not found.')
		).toBe(true);
	});
});

describe("serverResult", () => {
	test("an offline server got nothing", () => {
		expect(serverResult([], COMMANDS, [])).toEqual({
			lines: [],
			pill: { label: "Offline, not sent", tone: "neutral" },
		});
	});

	test("a server with a run got nothing yet", () => {
		expect(serverResult([], COMMANDS, [], true)).toEqual({
			lines: [],
			pill: { label: "In a run, not sent", tone: "wait" },
		});
	});

	test("waiting, taken, answered", () => {
		expect(label()).toBe("Waiting for the server");
		expect(label(item("a", true), item("b", false))).toBe(
			"Sent, no answer yet"
		);
		expect(label(item("a", true, ""), item("b", true, "Reloaded"))).toBe(
			"Answered"
		);
	});

	test("one bad answer shows before the rest is in", () => {
		expect(label(item("a", true, "Failed to load"), item("b", false))).toBe(
			"Check the answer"
		);
	});

	test("each answer stays with its command", () => {
		const { lines } = serverResult(["a", "b"], COMMANDS, [
			item("b", true, "Reloaded"),
			item("a", true, ""),
		]);
		expect(lines).toEqual([
			{ answer: "", command: "sm_reload_translations", id: "a" },
			{ answer: "Reloaded", command: "sm plugins reload rocket", id: "b" },
		]);
	});
});

describe("allAnswered", () => {
	test("not before the first look", () => {
		expect(allAnswered(undefined)).toBe(false);
		expect(allAnswered([item("a", true, "")])).toBe(true);
		expect(allAnswered([item("a", true)])).toBe(false);
	});
});
