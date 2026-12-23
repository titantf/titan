// A titan.tf page opened from inside the game arrives signed in, for players
// and staff (titantf/titan#1507): every plugin opens it with Titan_ShowSite
// (include/titan/site.inc), which asks titan-players for the player's one-time
// link. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { toPosix } from "../lib/posix-path";
import { SCRIPTING } from "./plugin-deps";

/** The only files that open the window themselves, and why. */
const DIRECT = [
	"include/titan/common/motd.inc", // the helper
	"include/titan/site.inc", // signed out when no link can be made
	"titan-items/outpost_details.sp", // the trader's Steam offer link and profile
	"titan-items/trade.sp", // a Steam trade offer
	"titan-players/ads.sp", // the ad window between rounds (#953)
	"titan-players/motd.sp", // asks for the one-time link
	"titan-seasonal/fools.sp", // the April Fools' video
	"titan-server/join.sp", // the welcome page, with its own one-time link
];

const read = (file: string) => readFileSync(join(SCRIPTING, file), "utf8");

describe("titan.tf pages opened from the game (#1507)", () => {
	test("no other plugin opens the window without asking for a link", () => {
		const direct = readdirSync(SCRIPTING, { encoding: "utf8", recursive: true })
			.map(toPosix)
			.filter((file) => file.endsWith(".sp") || file.endsWith(".inc"))
			.filter((file) => read(file).includes("Titan_ShowMOTD("))
			.sort();
		expect(direct).toEqual(DIRECT);
	});

	test("titan-players answers for the website only, never for another address", () => {
		const motd = read("titan-players/motd.sp");
		expect(motd).toContain('CreateNative("Titan_OpenSite", Native_OpenSite)');
		expect(motd).toContain("strncmp(url, origin, len) != 0");
		expect(motd).toContain("!Motd_IsSitePath(url[len])");
		expect(read("titan-players.sp")).toContain("Motd_CreateNatives();");
	});

	test("a missing titan-players still opens the public page", () => {
		const site = read("include/titan/site.inc");
		expect(site).toContain('MarkNativeAsOptional("Titan_OpenSite")');
		expect(site).toContain("Titan_ShowMOTD(client, title, url);");
	});
});
