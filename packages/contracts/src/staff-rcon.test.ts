import { describe, expect, test } from "bun:test";

import {
	isDisruptiveRcon,
	isSecretRcon,
	isSecretRconName,
	RCON_HIDDEN,
	rconWarning,
	redactRcon,
	redactRconOutput,
} from "./staff-rcon";

const SECRET = "hunter2";

describe("secrets in console lines", () => {
	test.each([
		`rcon_password ${SECRET}`,
		`rcon_password "${SECRET}"`,
		`rcon_password"${SECRET}"`,
		`"rcon_password" "${SECRET}"`,
		`RCON_PASSWORD ${SECRET}`,
		`sv_password ${SECRET}`,
		`tv_password ${SECRET}`,
		`sm_cvar rcon_password ${SECRET}`,
		`sm_rcon sv_password ${SECRET}`,
		`sv_setsteamaccount ${SECRET}`,
		`titan_partner_key ${SECRET}`,
		`say hi; rcon_password ${SECRET}`,
		`rcon_password ${SECRET}; status`,
	])("hides the value in %p", (line) => {
		expect(isSecretRcon(line)).toBe(true);
		expect(redactRcon(line)).not.toContain(SECRET);
		expect(redactRcon(line)).toContain(RCON_HIDDEN);
	});

	test("keeps the name, and the other commands of the line", () => {
		expect(redactRcon(`say hi; sv_password ${SECRET}; status`)).toBe(
			`say hi; sv_password ${RCON_HIDDEN}; status`
		);
		expect(redactRcon("rcon_password")).toBe("rcon_password");
	});

	test("leaves chat and everyday commands alone", () => {
		for (const line of [
			"say the password is on the wiki",
			"sm_say free tokens for all",
			"mp_timelimit 30",
			'sm_kick "Key Master" spam',
		]) {
			expect(isSecretRcon(line)).toBe(false);
			expect(redactRcon(line)).toBe(line);
		}
	});

	test("hides values in what the server answers", () => {
		const answers = [
			`"rcon_password" = "${SECRET}" ( def. "" )`,
			`rcon_password : ${SECRET} : , "sv" : remote console password`,
			`[SM] Value of cvar "sv_password": "${SECRET}"`,
			`sv_password is ${SECRET}`,
		];
		for (const answer of answers) {
			expect(redactRconOutput(answer)).not.toContain(SECRET);
		}
		expect(redactRconOutput('"mp_timelimit" = "30"')).toBe(
			'"mp_timelimit" = "30"'
		);
	});

	test("knows the names", () => {
		expect(isSecretRconName("tv_relaypassword")).toBe(true);
		expect(isSecretRconName("sv_webapikey")).toBe(true);
		expect(isSecretRconName("mp_timelimit")).toBe(false);
	});
});

describe("commands that ask first", () => {
	test.each([
		"quit",
		"exit",
		"_restart",
		"map cp_badlands",
		"changelevel cp_badlands",
		"sm_map cp_badlands",
		"sm_restartmap",
		"sm_kick @all",
		'sm_kick "@red" bye',
		"sm_slay @!me",
		"kickall",
		"mp_restartgame 5",
		"sm plugins unload titan-api",
		"sm_rcon quit",
		'sm_sc "map cp_badlands"',
		"say bye; quit",
		"QUIT",
	])("%p asks", (line) => {
		expect(rconWarning(line)).not.toBeNull();
	});

	test.each([
		"status",
		"map",
		"say quit",
		'say "brb; quit"',
		"sm_kick meanie",
		"sm_slay @me",
		"sm plugins list",
		"sm_say @all hi",
		"mp_timelimit 30",
	])("%p just runs", (line) => {
		expect(rconWarning(line)).toBeNull();
	});

	test("the list marks them by name", () => {
		expect(isDisruptiveRcon("map")).toBe(true);
		expect(isDisruptiveRcon("quit")).toBe(true);
		expect(isDisruptiveRcon("sm_kick")).toBe(false);
	});
});
