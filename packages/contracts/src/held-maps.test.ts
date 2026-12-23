// Maps on hold: which names and console lines are caught. The tests hold a map
// of their own, so they stay right when a real hold is added or lifted.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
	HELD_MAPS,
	heldMap,
	heldMapInCommand,
	heldMapMessage,
} from "./held-maps";

const HELD = { map: "mvm_test_held", reason: "it crashes the server" };

beforeAll(() => {
	HELD_MAPS.push(HELD);
});
afterAll(() => {
	HELD_MAPS.splice(HELD_MAPS.indexOf(HELD), 1);
});

test("a map on hold, whatever the spelling, and the message", () => {
	for (const name of [
		"mvm_test_held",
		" MVM_Test_Held ",
		"maps/mvm_test_held.bsp",
	]) {
		expect(heldMap(name), name).toBe(HELD);
	}
	expect(heldMap("mvm_test_held_v2")).toBeNull();
	expect(heldMap("")).toBeNull();
	expect(heldMapMessage(HELD)).toBe(
		"This map is on hold because it crashes the server"
	);
});

describe("heldMapInCommand", () => {
	test("every command that loads a map or sets the next one", () => {
		for (const line of [
			"changelevel mvm_test_held",
			"changelevel2 mvm_test_held start",
			"map mvm_test_held",
			"nextlevel mvm_test_held",
			"sm_map mvm_test_held",
			"sm_nextmap mvm_test_held",
			"sm_setnextmap mvm_test_held 2",
			"sm_votemap mvm_decoy mvm_test_held",
			'SM_MAP "MVM_Test_Held"',
			"status; sm_map mvm_test_held",
			'sm_rcon "changelevel mvm_test_held"',
			"sm_cvar sm_nextmap mvm_test_held",
		]) {
			expect(heldMapInCommand(line), line).toBe(HELD);
		}
	});

	test("other maps and other commands pass", () => {
		for (const line of [
			"",
			"status",
			"sm_map mvm_decoy",
			"sm_say mvm_test_held is on hold",
			"say sm_map mvm_test_held",
		]) {
			expect(heldMapInCommand(line), line).toBeNull();
		}
	});
});
