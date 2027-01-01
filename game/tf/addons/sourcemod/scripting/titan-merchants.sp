// titan-merchants: the merchants of the website in the game (titantf/titan#340).
// The Quartermaster (Supply Store), the Broker (Marketplace) and the Handler
// (Contracts) stand on three random spots of the map. Look at one from nearby
// and use him: his menu opens. He talks in a bubble only players nearby see.
// His name and job float over his head, he looks at who is near, and he speaks with
// the voice of his class (#6847).
//
// They stand still, so each is a prop with a class model, its idle animation
// and no collision, not a CBaseNPC bot: no player slot, nothing to hurt, no row
// on the scoreboard, nothing a sentry shoots at, and it works on a server
// without that extension. Off in Mann vs. Machine and in every mode that is not
// in titan_merchants_modes.
//
// Modules (titan-merchants/*.sp): lines (generated from merchants.json), merchants_pure
// (rules without the game, tested by tests/test-titan-merchants.sp), globals, sign (his
// name over his head), look (he turns to players), clothes (what he wears), spawn (on and
// off the map), talk (the bubble), voice (what goes with it), drop (the rare supply drop),
// use (looking at him and his menu).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <titan/version>
#include <titan/common/chat>
#include <titan/common/entity>
#include <titan/common/tf2>
#include <titan/common/utf8>
#include <titan/common/worldtext>
#include <titan/hidden>
#include <titan/nopay>
#include <titan/spots>
#include <titan/spots/track>
#undef REQUIRE_PLUGIN
#include <titan/afk>
#include <titan/api>
#include <titan/chat>
#include <titan/modes>
#include <titan/supply>
#define REQUIRE_PLUGIN

#include "titan-merchants/lines.sp"
#include "titan-merchants/merchants_pure.sp"
#include "titan-merchants/globals.sp"
#include "titan-merchants/sign.sp"
#include "titan-merchants/look.sp"
#include "titan-merchants/clothes.sp"
#include "titan-merchants/spawn.sp"
#include "titan-merchants/voice.sp"
#include "titan-merchants/talk.sp"
#include "titan-merchants/drop.sp"
#include "titan-merchants/use.sp"

public Plugin myinfo =
{
	name = "Titan Merchants",
	author = "Titan",
	description = "The Supply Store, Marketplace and Contracts merchants on the map, with their menus and lines",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	g_cvEnabled = CreateConVar("titan_merchants", "1",
		"Merchants on the map: Supply Store, Marketplace and Contracts (0 off, 1 on)", _, true, 0.0, true, 1.0);
	g_cvModes = CreateConVar("titan_merchants_modes", "normal x1000 winter halloween player-destruction class-wars randomizer mann-vs-mann",
		"Modes with merchants: ids of titan-modes, with a space between them; normal is a map without a mode. Never in Mann vs. Machine");
	g_cvDrop = CreateConVar("titan_merchants_drop_chance", "0.01",
		"Chance that a merchant calls in a supply drop when a player uses one, once per player and map, at most one drop per map (0 never)", _, true, 0.0, true, 1.0);
	AutoExecConfig(true, "titan-merchants");
	g_cvEnabled.AddChangeHook(ConVar_Changed);
	g_cvModes.AddChangeHook(ConVar_Changed);

	Drop_Init();
	Use_Init();
	HookEvent("teamplay_round_start", Event_RoundStart, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_win", Event_RoundWin);
}

public void OnMapStart()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Merchants_ResetClient(client);
	}
	Drop_MapStart();
	Voice_MapStart();
	Spawn_MapStart();
}

public void OnMapEnd()
{
	Spawn_MapEnd();
}

public void OnPluginEnd()
{
	Spawn_RemoveAll("the plugin stops");
	TitanSpots_Cleanup(); // the spot finder's script entity
}

public void OnClientPutInServer(int client)
{
	Merchants_ResetClient(client);
}

/** titan-modes reads the map's mode, and again when a mode's plugin loads later. */
public void TitanMode_OnChanged(const char[] id, const char[] gamemode)
{
	Spawn_Check();
}

public void ConVar_Changed(ConVar convar, const char[] oldValue, const char[] newValue)
{
	Spawn_Check();
}
