// AFK players have no weight in any vote (#1408): one AFK check for every
// plugin that counts players, votes withdrawn on going AFK and nothing passing
// on zero votes. Source pins; the counting itself is tested in
// tests/test-titan-afk.sp. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const GAME = join(import.meta.dir, "..", "..", "game");
const SCRIPTING = "tf/addons/sourcemod/scripting";
const RECOUNT_ON_CHANGE = /TitanAfk_OnChanged\([^)]*\)\n\{\n\tRecount/u;
const TAKEN_BACK_ON_LEAVING =
	/void AfkVotes_OnClientDisconnect\([^)]*\)\n\{[^}]*AfkVotes_TakeBack\(client\);\n\}/u;
const LAST_ON_LEAVING =
	/OnClientDisconnect\(int client\)\n\{[^}]*AfkVotes_OnClientDisconnect\(client\);[^\n]*\n\}/u;
const read = (rel: string) =>
	readFileSync(join(GAME, rel), "utf8").replaceAll("\r\n", "\n");

const include = read(`${SCRIPTING}/include/titan/afk.inc`);
const idle = read(`${SCRIPTING}/titan-players/idle.sp`);
const watcher = read(`${SCRIPTING}/titan-server/afkvotes.sp`);
const umc = read("server/plugins/umc/umc-rockthevote.sp");
const rtv = read("server/plugins/rockthevote.sp");
const gamevoting = read("server/plugins/gamevoting.sp");

describe("votes without AFK players (#1408)", () => {
	test("the check is the one that tags the name, from titan-players", () => {
		expect(idle).toContain(
			'CreateNative("Titan_IsClientAfk", Native_IsClientAfk);'
		);
		expect(idle).toContain("Idle_Announce(g_hFwdAway, client);");
		expect(idle).toContain("Idle_Announce(g_hFwdBack, client);");
		expect(include).toContain("return Titan_IsClientAfk(client);");
	});

	test("a spectator is AFK by the clock of titan-players, not of idlesystem (#3174)", () => {
		expect(idle).toContain("if (SpecAfk_Decides(client))");
		expect(idle).toContain("return g_bIdleSystem && !SpecAfk_Decides(client)");
		const spectators = read(`${SCRIPTING}/titan-players/spec_afk.sp`);
		// A click in spectator reaches the server as this command, never as a key.
		expect(spectators).toContain('"spec_next", "spec_prev"');
		// Going AFK or coming back never puts a spectator on a team.
		expect(spectators).not.toContain("ChangeClientTeam");
		expect(spectators).not.toContain("FakeClientCommand");
	});

	test("every plugin that counts players uses the shared include", () => {
		const plugins = [
			umc,
			rtv,
			gamevoting,
			read(`${SCRIPTING}/titan-mvm.sp`),
			read(`${SCRIPTING}/titan-server.sp`),
		];
		for (const source of plugins) {
			expect(source).toContain("#include <titan/afk>");
			expect(source).not.toContain("IdleSys_IsClientIdle(");
		}
	});

	test("rock the vote and vote kick count again when somebody goes AFK or comes back", () => {
		for (const source of [umc, rtv, gamevoting]) {
			expect(source).toContain("#define TITAN_AFK_WATCH");
			expect(source).toMatch(RECOUNT_ON_CHANGE);
			expect(source).toContain("TitanAfk_Met(");
			expect(source).toContain("TitanAfk_Touch(client);");
		}
		expect(umc).not.toContain("GetArraySize(rtv_clients) >= rtv_threshold");
	});

	test("rock the vote waits for the vote panel, also one that the same rtv opens (#3124)", () => {
		expect(umc).toContain(
			'MarkNativeAsOptional("NativeVotes_IsVoteInProgress");'
		);
		// Asked both when the rtv comes in and when the players are counted again.
		expect(umc.split("if (RTVMayStart())")).toHaveLength(2);
		expect(umc.split("if (!RTVMayStart())")).toHaveLength(2);
		expect(umc).toContain("RequestFrame(Frame_StartRTV);");
		// Only the count after that frame starts the vote.
		expect(umc.split('"RTV Start");')).toHaveLength(2);
	});

	test("the server player limit of a vote still counts everybody", () => {
		expect(umc).toContain("new clients = GetRealClientCount();");
		expect(gamevoting).toContain("if (players + afk < g_cvPlayers.IntValue)");
	});

	test("a vote cast before going AFK is withdrawn, zero votes pick no map", () => {
		expect(watcher).toContain("RedrawClientVoteMenu(client, true);");
		expect(watcher).toContain("NativeVotes_RedrawClientVote(client, true);");
		expect(watcher).toContain('"m_nPotentialVotes", potential');
		expect(watcher).toContain('FindConVar("sm_mapvote_novote")');
	});

	// The counting is tested on a real server: game/tests/vote-leave.sh.
	test("a player who voted and leaves gets the vote taken back first (#3150)", () => {
		expect(watcher).toMatch(TAKEN_BACK_ON_LEAVING);
		expect(watcher).not.toContain("NativeVotes_IsClientInVotePool(");
		expect(read(`${SCRIPTING}/titan-server.sp`)).toMatch(LAST_ON_LEAVING);
	});

	test("staff are left out of a vote kick, ban and mute at each step (#3342)", () => {
		for (const head of [
			"void OpenVote(",
			"void CastVote(",
			"void Recount()\n{",
		]) {
			const start = gamevoting.indexOf(head);
			expect(start).toBeGreaterThan(-1);
			expect(
				gamevoting.slice(start, gamevoting.indexOf("\n}", start))
			).toContain("IsImmune(");
		}
	});

	test("a Yes/No vote counts only who got its menu", () => {
		const votes = read("server/plugins/customvotes.sp");
		const start = votes.indexOf("int VotesNeeded(");
		const needed = votes.slice(start, votes.indexOf("\n}", start));
		expect(needed).toContain("if (g_bAsked[i] &&");
		expect(needed).toContain("!TitanAfk_Is(i)");
	});

	test("setup builds rockthevote and gamevoting over the stock ones", () => {
		expect(read("server/setup-addons.sh")).toContain(
			"for p in rockthevote gamevoting; do"
		);
	});
});
