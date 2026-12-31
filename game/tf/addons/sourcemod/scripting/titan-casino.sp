// titan-casino — in-game casino: jackpot, coinflip and betrayal RPS duels,
// towers (docs/game/ARCHITECTURE.md §10.1 "titan-casino", §13 "casino").
//
// Replaces the legacy titan/casino/{command,menu,variable,jackpot,coinflip,
// rps,tower}.sp (poker.sp was already disabled and is dropped) and the
// map-end refunds of core.sp:1196,1205 / titan-core.sp:1163,1172.
//
// No SQL and no client-side money: every wager is a server-decided, escrowed
// event (`casino.jackpot.deposit|draw`, `casino.duel.create|accept|cancel`,
// `casino.towers.start|step|cashout`), emitted immediate + fail-if-offline.
// Outcomes (winner, coin side, bomb layout) come from the server's result in
// TitanAPI_OnEventResult; the plugin only animates them. At map end the plugin
// emits the server-scoped `casino.mapEnd`, which refunds open jackpot
// deposits and unfinished tower stakes and cancels open duels. A lone jackpot
// round is refunded on timeout or when its entrant leaves, and a fresh server
// start refunds the rounds it left open (jackpot_refund.sp, #1254). A plugin
// start, also a reload, gives back the open towers and duels it cannot know (#2982).
//
// Modules (titan-casino/*.sp): globals, menu (hub + rules), stakes (how many
// Lucky Coins), jackpot (+ slide, refund), duels_*
// (coinflip + rps: state, entry, challenge, opponent, results), towers +
// towers_panel, results (dispatch).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#undef REQUIRE_PLUGIN
#include <titan/chat>
#define REQUIRE_PLUGIN
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/version>
// Not <titan/common/stocks>: its handle.inc menu stock fails -E when unused (foundation include).
#include <titan/common/number>
#include <titan/common/format>
#include <titan/common/string>
#include <titan/common/hudplace>
#include <titan/casino>
#include <titan/arcade>
#include <titan/perf>
#include <titan/events/casino>

#include "titan-casino/globals.sp"
#include "titan-casino/menu.sp"
#include "titan-casino/jackpot.sp"
#include "titan-casino/jackpot_command.sp"
#include "titan-casino/jackpot_slide.sp"
#include "titan-casino/jackpot_refund.sp"
#include "titan-casino/duels.sp"
#include "titan-casino/duels_entry.sp"
#include "titan-casino/duels_challenge.sp"
#include "titan-casino/duels_opponent.sp"
#include "titan-casino/duels_results.sp"
#include "titan-casino/towers.sp"
#include "titan-casino/towers_panel.sp"
#include "titan-casino/results.sp"
#include "titan-casino/stakes.sp"

public Plugin myinfo =
{
	name = "Titan Casino",
	author = "Titan",
	description = "Jackpot, coinflip / RPS duels and towers (server-authoritative escrow)",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	JackpotRefund_OnLoad(late);
	return APLRes_Success;
}

public void OnPluginStart()
{
	Globals_Init();
	Menu_Init();
	Jackpot_Init();
	JackpotRefund_Init();
	Duels_Init();
	Towers_Init();
	Stakes_Init();

	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	if (g_bApi)
	{
		JackpotRefund_OnApiReady();
		Casino_CloseLeftOpen();
	}
	LogMessage("titan-casino: menu sweep, stake menu, one press to play, play again, how it works");
	LogMessage("titan-casino: every game of chance says that winnings can't be withdrawn");
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
		JackpotRefund_OnApiReady();
		Casino_CloseLeftOpen();
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
	}
}

public void OnMapStart()
{
	Globals_Precache();
	Jackpot_OnMapStart();
	Towers_OnMapStart();
}

public void OnMapEnd()
{
	// Legacy OnMapEnd refunded jackpot deposits and tower stakes in place; the
	// server now refunds every open escrow of this server (only escrow created
	// before this event) and cancels open duels.
	if (g_bApi)
	{
		Casino_EmitMapEnd(false);
	}
	Jackpot_Reset(false);
	Duels_ResetAll();
	Towers_ResetAll();
}

static bool Casino_EmitMapEnd(bool keepJackpot)
{
	char map[64];
	GetCurrentMap(map, sizeof(map));
	JSONObject payload = new JSONObject();
	payload.SetString("map", map);
	if (keepJackpot)
	{
		payload.SetBool("keepJackpot", true);
	}
	bool queued = TitanAPI_Emit(0, TITAN_EV_CASINO_MAP_END, payload, TITAN_EV_CASINO_MAP_END_FLAGS);
	delete payload;
	return queued;
}

/**
 * Once per plugin start: a tower or duel that was open before a reload has no
 * panel any more, so its stake goes back now and not at map end (#2982). The
 * jackpot has its own way back (jackpot_refund.sp).
 */
static void Casino_CloseLeftOpen()
{
	static bool s_Done;
	if (!s_Done && Casino_EmitMapEnd(true))
	{
		s_Done = true;
		LogMessage("titan-casino: open towers and duels from before this start are given back");
	}
}

public void OnClientDisconnect(int client)
{
	Duels_OnDisconnect(client);
	Towers_ResetClient(client);
	Jackpot_OnDisconnect(client);
	JackpotRefund_ResetClient(client);
	Globals_ResetClient(client);
	Stakes_ResetClient(client);
}
