// Mutes, gags and bans that hold and end: source pins of titan-admin/comms.sp,
// titan-admin/bans.sp and the anti-spam of titan-chat. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ADMIN_COMMS_MAX_MINUTES } from "../../packages/game-contract/src";

const ROOT = join(import.meta.dir, "..", "..");
const repoFile = (path: string) =>
	readFileSync(join(ROOT, path), "utf8").replaceAll("\r\n", "\n");
const read = (name: string) =>
	repoFile(`game/tf/addons/sourcemod/scripting/${name}`);

const DEFAULT_RE = /#define COMMS_DEFAULT_MINUTES (?<minutes>\d+)/u;
const MAX_RE = /#define COMMS_MAX_MINUTES (?<minutes>\d+)/u;

/** Body of `header` up to the next top-level closing brace. */
function fn(source: string, header: string): string {
	const start = source.indexOf(header);
	expect(start).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n}\n", start));
}

describe("mutes and gags hold until they end", () => {
	const comms = read("titan-admin/comms.sp");
	const main = read("titan-admin.sp");

	test("the plugin and the website agree on the lengths", () => {
		const minutes = comms.match(DEFAULT_RE)?.groups?.minutes;
		expect(repoFile("apps/server/src/services/chat/network-gags.ts")).toContain(
			`NETWORK_GAG_MS = ${minutes} * 60_000;`
		);
		expect(Number(comms.match(MAX_RE)?.groups?.minutes)).toBe(
			ADMIN_COMMS_MAX_MINUTES
		);
	});

	test("they are put back at join, on an update and after a plugin reload", () => {
		for (const header of [
			"public void OnClientPutInServer(",
			"public void OnClientPostAdminCheck(",
			"public void TitanAPI_OnPlayerLoaded(",
			"public void TitanAPI_OnPlayerSectionUpdated(",
		]) {
			expect(fn(main, header)).toContain("Comms_Sync(client);");
		}
		expect(fn(main, "public void OnAllPluginsLoaded(")).toContain(
			"Comms_SyncAll();"
		);
		expect(fn(main, "public void OnLibraryAdded(")).toContain(
			"Comms_SyncAll();"
		);
		expect(fn(comms, "public Action Timer_CommsCheck(")).toContain(
			"Comms_SyncAll();"
		);
	});

	test("a plugin update keeps them, and a vote kick, in a file", () => {
		expect(fn(comms, "void Comms_Init(")).toContain("Comms_LoadHolds();");
		expect(fn(comms, "public Action Timer_CommsCheck(")).toContain(
			"Comms_SaveHolds();"
		);
		expect(fn(main, "public void OnPluginEnd(")).toContain(
			"Comms_SaveHolds();"
		);
		for (const plugin of ["gamevoting", "votemute"]) {
			const source = repoFile(`game/server/plugins/${plugin}.sp`);
			expect(fn(source, "public void OnPluginStart(")).toContain(
				"HoldFile_Load("
			);
			expect(source).toContain("HoldFile_Save(");
		}
	});

	test("only staff give one for every server; a vote or the console stays here", () => {
		expect(fn(comms, "static bool Comms_Send(")).toContain(
			"change == COMMS_LIFTED || (change > 0 && staff)"
		);
		const log = fn(read("titan-admin/log.sp"), "public Action OnLogAction(");
		expect(log.indexOf("!Admin_IsHuman(client)")).toBeLessThan(
			log.indexOf("Comms_OnStaffAction(client, target);")
		);
	});

	test("sm_silence with minutes gives a silenced player the new length", () => {
		const action = fn(comms, "void Comms_OnStaffAction(");
		expect(action).toContain("s_bSilence && s_iMinutes > 0");
		expect(action).toContain("Comms_OnChange(target, kind, true);");
	});

	test("a change the plugin makes itself is not sent as a staff action", () => {
		expect(fn(comms, "static void Comms_OnChange(")).toContain(
			"if (s_bApplying ||"
		);
	});
});

describe("in-game bans", () => {
	const bans = read("titan-admin/bans.sp");

	test("the account is held until the website answers", () => {
		expect(fn(bans, "public Action OnBanClient(")).toContain(
			"IpBans_Hold(steamId, "
		);
		expect(fn(bans, "public void Bans_OnBanResult(")).toContain(
			"IpBans_Forget(steamId);"
		);
		expect(fn(bans, "public Action OnRemoveBan(")).toContain(
			"IpBans_Forget(steamId);"
		);
	});

	test("a ban that is still queued keeps the account held", () => {
		const result = fn(bans, "public void Bans_OnBanResult(");
		const queued = result.indexOf("IpBans_Settle(steamId, status);");
		expect(queued).toBeGreaterThan(result.indexOf("TitanEvent_Retry"));
		expect(queued).toBeLessThan(result.indexOf("IpBans_Forget(steamId);"));
		expect(fn(read("titan-admin/ipbans.sp"), "void IpBans_Settle(")).toContain(
			"ban.lost = true;"
		);
	});

	test("staff hear what the website did with sm_unban", () => {
		expect(fn(bans, "static void Bans_EmitUnban(")).toContain(
			"Bans_OnUnbanResult, GetClientUserId(actor));"
		);
		const answer = fn(
			read("titan-admin/ipbans.sp"),
			"public void Bans_OnUnbanResult("
		);
		for (const code of ["WEB_UNBAN_REQUIRED", "NOT_BANNED"]) {
			expect(answer).toContain(`StrEqual(code, "${code}")`);
			expect(
				repoFile("apps/server/src/services/game/server-admin/bans.ts")
			).toContain(`"${code}"`);
		}
	});

	test("sm_addban leaves no local ban behind a website ban", () => {
		expect(fn(bans, "public Action OnBanIdentity(")).toContain(
			'"titan", identity, false, true);'
		);
		expect(fn(bans, "public void Bans_OnBanResult(")).toContain(
			"RemoveBan(fallback, BANFLAG_AUTHID, BAN_FALLBACK_COMMAND, actor);"
		);
		// Taking the local copy away is not an unban on the website.
		expect(fn(bans, "public Action OnRemoveBan(")).toContain(
			"StrEqual(command, BAN_FALLBACK_COMMAND)"
		);
	});
});

describe("chat anti-spam", () => {
	test("its gag ends by itself: titan-chat's own, not basecomm's", () => {
		const say = read("titan-chat/say.sp");
		expect(say).not.toContain("sm_gag");
		expect(fn(say, "static bool Say_IsSpam(")).toContain(
			"g_fSpamGagUntil[client] = now + CHAT_SPAM_GAG_SECONDS;"
		);
		expect(fn(say, "void Say_OnDisconnect(")).toContain(
			"g_fSpamGagUntil[client] = 0.0;"
		);
		expect(
			fn(read("titan-chat/stocks.sp"), "stock bool Chat_IsGagged(")
		).toContain("g_fSpamGagUntil[client] > GetEngineTime()");
	});
});
