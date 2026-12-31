// What a reload says about each server (titantf/titan#1076).
import { describe, expect, test } from "bun:test";

import {
	allAnswered,
	answerLooksBad,
	heldServers,
	mergeSent,
	reloadIds,
	serverResult,
} from "./reload-model";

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

describe("mergeSent", () => {
	const server = (id: string, commandIds: string[], held = false) => ({
		address: `${id}.titan.tf:27015`,
		commandIds,
		countryId: "HK",
		flagId: "",
		held,
		id,
		name: id,
		region: "HK",
	});
	const send = (...servers: ReturnType<typeof server>[]) => ({
		request: {
			cfg: "",
			phrases: true,
			plugin: "rocket",
			serverIds: servers.map(({ id }) => id),
		},
		sent: { commands: COMMANDS, servers },
		sentAt: 1,
	});
	const first = send(
		server("one", ["a", "b"]),
		server("run", [], true),
		server("two", ["c", "d"])
	);

	test("a held server gets its later send, the others stay (#5298)", () => {
		expect(heldServers(mergeSent([first]))).toEqual(["run"]);
		const merged = mergeSent([first, send(server("run", ["e", "f"]))]);
		expect(merged.commands).toEqual(COMMANDS);
		expect(merged.servers.map(({ id }) => id)).toEqual(["one", "run", "two"]);
		expect(reloadIds(merged)).toEqual(["a", "b", "e", "f", "c", "d"]);
		expect(heldServers(merged)).toEqual([]);
	});

	test("nothing sent yet", () => {
		expect(mergeSent([])).toEqual({ commands: [], servers: [] });
	});
});

describe("allAnswered", () => {
	test("not before the first look", () => {
		expect(allAnswered(undefined)).toBe(false);
		expect(allAnswered([item("a", true, "")])).toBe(true);
		expect(allAnswered([item("a", true)])).toBe(false);
	});
});
