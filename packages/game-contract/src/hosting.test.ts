// The game server files the website and tools/fleet both render.
import { describe, expect, test } from "bun:test";

import {
	createBlockers,
	renderApiCfg,
	SIMULATED_PROVISIONER,
	srcdsVariables,
} from "./hosting";

const TOKEN = `gs_${"a".repeat(43)}`;

describe("renderApiCfg", () => {
	test("points at the site's game API; plain http only on this machine", () => {
		const live = renderApiCfg("https://hype.titan.tf", TOKEN);
		expect(live).toContain(
			'"base_url"        "https://hype.titan.tf/api/game/v1"'
		);
		expect(live).toContain(`"token"           "${TOKEN}"`);
		expect(live).toContain('"allow_insecure"  "0"');
		expect(renderApiCfg("http://localhost:3001", TOKEN)).toContain(
			'"allow_insecure"  "1"'
		);
		expect(renderApiCfg("http://hype.example.com", TOKEN)).toContain(
			'"allow_insecure"  "0"'
		);
	});

	test("refuses a value that would end the quoted string", () => {
		expect(() => renderApiCfg('https://x" "token', TOKEN)).toThrow();
		expect(() => renderApiCfg("https://x", `${TOKEN}\n}`)).toThrow();
	});
});

describe("srcdsVariables", () => {
	test("maps the registry region to sv_region; Hillsboro is US West", () => {
		const base = {
			hostname: "Titan EU Hub",
			location: "fsn1",
			maxPlayers: 24,
			region: "EU",
			startMap: "cp_badlands",
		};
		expect(srcdsVariables(base)).toEqual({
			SRCDS_HOSTNAME: "Titan EU Hub",
			SRCDS_MAXPLAYERS: "24",
			SRCDS_REGION: "3",
			SRCDS_STARTMAP: "cp_badlands",
		});
		expect(
			srcdsVariables({ ...base, location: "hil", region: "US" }).SRCDS_REGION
		).toBe("1");
		expect(srcdsVariables({ ...base, gslt: "G".repeat(32) }).SRCDS_TOKEN).toBe(
			"G".repeat(32)
		);
	});
});

describe("createBlockers", () => {
	const offered = { ember: ["fsn1", "nbg1"] };

	test("the simulated provisioner and a closed location block a create", () => {
		expect(
			createBlockers(
				{ offered, provisioner: SIMULATED_PROVISIONER },
				"ember",
				"sin"
			)
		).toEqual([
			'this Alchemy runs its simulated provisioner ("local"): it cannot create real machines',
			"Alchemy does not offer ember in sin right now (open: fsn1, nbg1)",
		]);
	});

	test("nothing known blocks nothing", () => {
		expect(
			createBlockers({ offered: null, provisioner: null }, "ember", "sin")
		).toEqual([]);
		expect(
			createBlockers({ offered, provisioner: "alchemy" }, "ember", "fsn1")
		).toEqual([]);
	});
});
