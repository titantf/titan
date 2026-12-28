import { describe, expect, test } from "bun:test";

import { HELD_MAPS } from "./held-maps";
import {
	baseName,
	cleanHostPath,
	formatBytes,
	HOST_PATH_MAX,
	HOST_UPLOAD_PATH_RE,
	hasSecretText,
	hostCommandProblem,
	isHiddenHostPath,
	isSecretHostPath,
	isStoppingAction,
	mayHavePlayers,
	parentPath,
} from "./staff-server-hosts";

describe("cleanHostPath", () => {
	test("cleans slashes and dots", () => {
		expect(cleanHostPath("")).toBe("");
		expect(cleanHostPath("/")).toBe("");
		expect(cleanHostPath(" cfg\\maplist.txt ")).toBe("cfg/maplist.txt");
		expect(cleanHostPath("//addons/./sourcemod//")).toBe("addons/sourcemod");
	});

	test("refuses paths that leave the folder or are odd", () => {
		expect(cleanHostPath("../etc/passwd")).toBeNull();
		expect(cleanHostPath("cfg/../../x")).toBeNull();
		expect(cleanHostPath("cfg/a\nb")).toBeNull();
		expect(cleanHostPath("cfg/name /x")).toBeNull();
		expect(cleanHostPath("a".repeat(HOST_PATH_MAX + 1))).toBeNull();
	});

	test("base name and parent", () => {
		expect(baseName("cfg/maplist.txt")).toBe("maplist.txt");
		expect(baseName("top.txt")).toBe("top.txt");
		expect(parentPath("cfg/maplist.txt")).toBe("cfg");
		expect(parentPath("top.txt")).toBe("");
	});
});

describe("isHiddenHostPath", () => {
	test("hides files with keys or passwords and dot files", () => {
		for (const path of [
			"cfg/server.cfg",
			"cfg/SERVER.CFG",
			"addons/sourcemod/configs/databases.cfg",
			"addons/sourcemod/configs/titan/api.cfg",
			".env",
			"cfg/.git/config",
			"keys/id_rsa",
			"secrets/x.txt",
			"steam_token.txt",
			"admin_password.ini",
			"tls/site.pem",
		]) {
			expect(isHiddenHostPath(path), path).toBe(true);
		}
	});

	test("hides them through odd spellings, copies and short names too", () => {
		for (const raw of [
			"cfg//Server.cfg",
			"/cfg/./server.cfg",
			"cfg\\SERVER.CFG",
			"addons\\sourcemod\\configs\\titan\\API.cfg",
			"cfg/server.cfg.",
			"cfg/server.cfg.bak",
			"cfg/server.cfg~",
			"cfg/server.cfg::$DATA",
			"cfg/server_old.cfg",
			"cfg/server (copy).cfg",
			"configs/databases.bak",
			"configs/databases-2026.cfg",
			"configs/discord.cfg",
			"cfg/sourcemod/discord_calladmin.cfg",
			"configs/RemoteTargets.cfg",
			"configs/titan/rtd.local.cfg",
			"configs/titan/secrets.cfg",
			"configs/DATABA~1.CFG",
			"keys/id_ed25519.pub",
			"configs/steam_apikey.txt",
			"configs/webhooks.txt",
			"cfg/\uFF53erver.cfg",
		]) {
			const path = cleanHostPath(raw);
			expect(path === null || isHiddenHostPath(path), raw).toBe(true);
		}
	});

	test("a dot folder is hidden but holds no secret by its name", () => {
		expect(isHiddenHostPath("cfg/.git")).toBe(true);
		expect(isSecretHostPath("cfg/.git")).toBe(false);
		expect(isSecretHostPath("cfg/server.cfg")).toBe(true);
		expect(isSecretHostPath("site/.env")).toBe(true);
	});

	test("shows ordinary game files", () => {
		for (const path of [
			"",
			"cfg/maplist.txt",
			"cfg/mapcycle.txt",
			"addons/sourcemod/plugins/titan.smx",
			"addons/sourcemod/configs/admins_simple.ini",
			"maps/cp_badlands.bsp",
			"addons/sourcemod/configs/titan/api.example.cfg",
			"addons/metamod/bin/server.so",
			"cfg/config_server.cfg",
		]) {
			expect(isHiddenHostPath(path), path).toBe(false);
		}
	});
});

const DIGITS = ["01234567", "89abcdef"].join("");

describe("hasSecretText", () => {
	test("finds passwords, tokens, webhooks and private keys", () => {
		for (const text of [
			'hostname "Titan"\nrcon_password "abc"\n',
			"sm_cvar sv_password abc",
			"exec x.cfg; tv_password abc",
			'\t"password"\t\t"correct-horse"',
			// Built from parts: a made-up key must not look real to the secret scan.
			`"api_key": "${DIGITS}",`,
			`bot_token = ${DIGITS} // from the site`,
			"see https://discord.com/api/webhooks/123/abc",
			["-----BEGIN", "PRIVATE KEY-----"].join(" "),
		]) {
			expect(hasSecretText(text), text).toBe(true);
		}
	});

	test("lets ordinary settings through", () => {
		for (const text of [
			"cp_badlands\npl_upward\n",
			'rcon_password ""',
			"rcon_password // set on the machine",
			'"PassInfoVar" "_password"',
			"token is the word a player types",
			"sm_vote_delay 30",
			"rcon_passwords",
			`token ${"x ".repeat(2000)}`,
		]) {
			expect(hasSecretText(text), text.slice(0, 60)).toBe(false);
		}
	});
});

test("only the upload route of one server gets the larger body limit", () => {
	const id = "a".repeat(24);
	const base = `/api/servers/admin/hosts/${id}/files`;
	expect(HOST_UPLOAD_PATH_RE.test(`${base}/upload`)).toBe(true);
	expect(HOST_UPLOAD_PATH_RE.test(`${base}/content`)).toBe(false);
	expect(HOST_UPLOAD_PATH_RE.test(`${base}/upload/x`)).toBe(false);
	expect(
		HOST_UPLOAD_PATH_RE.test("/api/servers/admin/hosts/x/files/upload")
	).toBe(false);
});

describe("hostCommandProblem", () => {
	test("allows ordinary commands", () => {
		expect(hostCommandProblem("status")).toBeNull();
		expect(hostCommandProblem("sm plugins list")).toBeNull();
		expect(hostCommandProblem("changelevel cp_badlands")).toBeNull();
	});

	test("refuses a map on hold, with the reason", () => {
		const held = { map: "mvm_test_held", reason: "it crashes the server" };
		HELD_MAPS.push(held);
		try {
			expect(hostCommandProblem("changelevel mvm_test_held")).toBe(
				"This map is on hold because it crashes the server"
			);
		} finally {
			HELD_MAPS.splice(HELD_MAPS.indexOf(held), 1);
		}
	});

	test("refuses empty, long, multi line, secret and power commands", () => {
		expect(hostCommandProblem("  ")).not.toBeNull();
		expect(hostCommandProblem("x".repeat(300))).not.toBeNull();
		expect(hostCommandProblem("say hi\nquit")).not.toBeNull();
		expect(hostCommandProblem("rcon_password abc")).not.toBeNull();
		expect(hostCommandProblem("sv_setsteamaccount abc")).not.toBeNull();
		expect(hostCommandProblem("sm_cvar sv_password x")).not.toBeNull();
		expect(hostCommandProblem("quit")).not.toBeNull();
		expect(hostCommandProblem("_restart")).not.toBeNull();
	});

	test("refuses a stop command anywhere in the line, as the live console does", () => {
		for (const command of [
			"say hi; quit",
			"status;_restart",
			'"quit"',
			'say hi; "exit"',
			"sm_rcon quit",
			"rcon killserver",
		]) {
			expect(hostCommandProblem(command), command).toContain("power buttons");
		}
		expect(hostCommandProblem('say "brb; quit"')).toBeNull();
		expect(hostCommandProblem("say restart soon")).toBeNull();
	});
});

test("only start skips the player check", () => {
	expect(isStoppingAction("start")).toBe(false);
	expect(isStoppingAction("restart")).toBe(true);
	expect(isStoppingAction("stop")).toBe(true);
	expect(isStoppingAction("kill")).toBe(true);
});

test("an unknown player count is not an empty server", () => {
	expect(mayHavePlayers(0, "running")).toBe(false);
	expect(mayHavePlayers(1, "running")).toBe(true);
	expect(mayHavePlayers(null, "running")).toBe(true);
	expect(mayHavePlayers(null, "starting")).toBe(true);
	expect(mayHavePlayers(null, null)).toBe(true);
	expect(mayHavePlayers(null, "stopped")).toBe(false);
	expect(mayHavePlayers(null, "crashed")).toBe(false);
});

test("formatBytes", () => {
	expect(formatBytes(512)).toBe("512 B");
	expect(formatBytes(1536)).toBe("1.5 KB");
	expect(formatBytes(50 * 1024 * 1024)).toBe("50 MB");
});
