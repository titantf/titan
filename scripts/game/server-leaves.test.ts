// The website's list of who is on a server: a player who leaves goes off it at
// once, and a map change takes nobody off it. Source pins.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting"
);
const read = (name: string) =>
	readFileSync(join(SCRIPTING, name), "utf8").replaceAll("\r\n", "\n");
const UNLOADING =
	/void TitanAPI_OnPlayerUnloading\(int client, bool mapChange\)\n\{\n\tStatus_OnPlayerUnloading\(client, mapChange\);/u;
const LEAVE =
	/if \(listed && !mapChange\)\n\t\{\n\t\tStatus_SendPlayer\(client, "leave"\);/u;
const CONNECTED =
	/void OnClientConnected\(int client\)\n\{\n\tStatus_OnClientConnected\(client\);/u;

describe("leaves on the live player list", () => {
	test("a leave is sent while titan-api still knows the SteamID", () => {
		expect(read("titan-server.sp")).toMatch(UNLOADING);
		expect(read("titan-server.sp")).not.toContain("Status_OnClientDisconnect");
	});

	test("titan-api says whether it is a map change: then nobody leaves", () => {
		expect(read("titan-server/status.sp")).toMatch(LEAVE);
	});

	test("the next player in the slot starts unlisted", () => {
		expect(read("titan-server.sp")).toMatch(CONNECTED);
	});
});
