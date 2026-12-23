import { describe, expect, test } from "bun:test";

import { HELD_MAPS } from "./held-maps";
import {
	baseName,
	cleanHostPath,
	formatBytes,
	HOST_PATH_MAX,
	hostCommandProblem,
	isHiddenHostPath,
	isStoppingAction,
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

	test("shows ordinary game files", () => {
		for (const path of [
			"",
			"cfg/maplist.txt",
			"cfg/mapcycle.txt",
			"addons/sourcemod/plugins/titan.smx",
			"addons/sourcemod/configs/admins_simple.ini",
			"maps/cp_badlands.bsp",
		]) {
			expect(isHiddenHostPath(path), path).toBe(false);
		}
	});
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
});

test("only start skips the player check", () => {
	expect(isStoppingAction("start")).toBe(false);
	expect(isStoppingAction("restart")).toBe(true);
	expect(isStoppingAction("stop")).toBe(true);
	expect(isStoppingAction("kill")).toBe(true);
});

test("formatBytes", () => {
	expect(formatBytes(512)).toBe("512 B");
	expect(formatBytes(1536)).toBe("1.5 KB");
	expect(formatBytes(50 * 1024 * 1024)).toBe("50 MB");
});
