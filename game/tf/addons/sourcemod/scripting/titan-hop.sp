// titan-hop: the in-game server hop menu and its chat advert (server-admin
// domain, docs/game/ARCHITECTURE.md §10.1 "titan-hop"). Replaces the community
// serverhop.smx (JoinedSenses TF2-ServerHop) and its hand-written
// configs/serverhop.cfg: the server list is `GET /servers/hop`, built by the
// website from the heartbeats, so it never goes stale when servers change.
//
// `!hop`, `!servers`, `!serverhop` open the menu: Recommended, By region,
// By mode, Favourites (the player's website favourites) and partner rows
// (Renown for Mann vs. Machine, served by the website). Picking a server
// shows a confirm panel, then the client is redirected (see join.sp for why
// `redirect` plus a printed `connect` line and not the askconnect box).
// Every few minutes (`titan_hop_advert_minutes`) a chat line names the
// busiest other server with free slots.
//
// No SQL, no sockets: reads only through titan-api (TitanAPI_Get). Text from
// the website goes through TitanAPI_SanitizeRemoteText.
//
// Modules (titan-hop/*.sp): globals, cache (shared hop list), favorites,
// partners (partner rows and their panel), menu (menus and confirm panel),
// join (redirect), advert.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <ripext>
#include <titan/api>
#include <titan/version>
#include <titan/common/chat>
#include <titan/common/string>

#include "titan-hop/globals.sp"
#include "titan-hop/cache.sp"
#include "titan-hop/favorites.sp"
#include "titan-hop/join.sp"
#include "titan-hop/partners.sp"
#include "titan-hop/menu.sp"
#include "titan-hop/advert.sp"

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
	AutoExecConfig(true, "titan-hop");
	g_bApi = LibraryExists(TITAN_API_LIBRARY);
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
}

public void OnClientDisconnect(int client)
{
	Favorites_ResetClient(client);
	Menu_ResetClient(client);
}
