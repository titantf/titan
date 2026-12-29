// titan-hop: the in-game server hop menu and its chat advert (server-admin
// domain, docs/game/ARCHITECTURE.md §10.1 "titan-hop"). Replaces the community
// serverhop.smx (JoinedSenses TF2-ServerHop) and its hand-written
// configs/serverhop.cfg: the server list is `GET /servers/hop`, built by the
// website from the heartbeats, so it never goes stale when servers change.
//
// `!hop`, `!servers`, `!serverhop` open the menu: Recommended, By region,
// By mode, Favourites (the player's website favourites) and partner rows
// (Renown for Mann vs. Machine, served by the website). `!hop <text>` finds
// servers by name, map, mode or region (#1915). Picking a server
// shows a confirm panel with who plays there (#1978), then the client is redirected (see join.sp for why
// `redirect` plus a printed `connect` line and not the askconnect box).
// Every few minutes (`titan_hop_advert_minutes`) a chat line names the
// busiest other server with free slots, and a hop tells everyone where the
// player went (`titan_hop_broadcast`, as the old serverhop did). An AFK player
// on a quiet server is offered a busier one (`titan_hop_afk_players`, #181), or,
// with Auto seed on (`!autoseed`, #1691), goes to a server that needs players.
//
// No SQL, no sockets: only through titan-api (TitanAPI_Get, TitanAPI_Post). Text from
// the website goes through TitanAPI_SanitizeRemoteText.
//
// Modules (titan-hop/*.sp): slots_pure (the slots kept for Titan+), globals, nearest (region order per player), cache (shared hop list), favorites,
// partners (partner rows and their panel), menu (menus and the server search), confirm (join panel),
// roster_pure and roster (the player names on that panel), join (redirect), advert, auto_seed_pure and auto_seed (Auto seed), afk_pure and
// afk_offer (the offer to AFK players).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <ripext>
#include <geoip>
#include <titan/api>
#include <titan/version>
#include <titan/common/chat>
#include <titan/common/connect>
#include <titan/common/loading>
#include <titan/common/fit>
#include <titan/common/wrap>
#include <titan/common/string>
#include <titan/common/tf2>
#include <titan/search>
#undef REQUIRE_PLUGIN
#define TITAN_AFK_WATCH
#include <titan/afk>
#include <titan/chat>
#include <titan/hud>
#define REQUIRE_PLUGIN

#include "titan-hop/slots_pure.sp"
#include "titan-hop/globals.sp"
#include "titan-hop/nearest.sp"
#include "titan-hop/cache.sp"
#include "titan-hop/favorites.sp"
#include "titan-hop/join.sp"
#include "titan-hop/partners.sp"
#include "titan-hop/menu.sp"
#include "titan-hop/roster_pure.sp"
#include "titan-hop/roster.sp"
#include "titan-hop/confirm.sp"
#include "titan-hop/advert.sp"
#include "titan-hop/auto_seed_pure.sp"
#include "titan-hop/auto_seed.sp"
#include "titan-hop/afk_pure.sp"
#include "titan-hop/afk_offer.sp"

public Plugin myinfo =
{
	name = "Titan Hop",
	author = "Titan",
	description = "Server hop menu (!hop, !servers) and server adverts from the Titan server list",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Globals_Init();
	Cache_Init();
	Menu_Init();
	Advert_Init();
	AutoSeed_Init();
	AfkOffer_Init();
	AutoExecConfig(true, "titan-hop");
	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	LogMessage("titan-hop: menu sweep, a full or offline server goes back to the list");
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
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
	Advert_OnMapStart();
	AfkOffer_OnMapStart();
	Roster_OnMapStart();
}

public void OnClientDisconnect(int client)
{
	Favorites_ResetClient(client);
	Menu_ResetClient(client);
	Nearest_ResetClient(client);
	AutoSeed_ResetClient(client);
	AfkOffer_ResetClient(client);
}
