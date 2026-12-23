// titan-items — inventory and loadout of the items domain (docs/game/ARCHITECTURE.md §10.1).
//
// Backpack (all / type / rarity / search / chests), the item inspect panel
// (use, equip, favourite, delete, sell, what a chest can give), the loadout panel with presets A–H,
// random-from-favourites slots, `/refresh`, `/preview`, the store hub,
// in-game trade requests, the Outpost's trade listings (#1379) with the chat ads
// of Titan+ players (#1372), and Paint Cans on name tags and titles (#1357).
// Replaces titan/item/inventory/*, titan/item/loadout/*,
// titan/item/function/{preview,item,message,rarity}.sp, titan/item/trade.sp and
// titan/item/store.sp.
//
// Persistence only through titan-api: reads from the `loadout`/`settings`
// snapshot sections and GET /players/:id/inventory*, changes as `items.*`
// events (outcomes through TitanAPI_OnEventResult). No SQL.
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
#include <titan/events/items>
#include <titan/events/store>
#include <titan/common/entity>
#include <titan/common/string>
#include <titan/common/number>
#include <titan/common/format>
#include <titan/common/chat-state>
#include <titan/common/time>
#include <titan/site>
#include <titan/common/wrap>
#include <titan/common/loading>
#include <titan/perf>
#include <titan/menu>
#include <titan/items>
#include <titan/arcade>

#undef REQUIRE_PLUGIN
#include <basecomm>
#include <titan/effects>
#define REQUIRE_PLUGIN

#include "titan-items/globals.sp"
#include "titan-items/paint-pure.sp"
#include "titan-items/slots.sp"
#include "titan-items/messages.sp"
#include "titan-items/actions.sp"
#include "titan-items/actions_results.sp"
#include "titan-items/backpack.sp"
#include "titan-items/invcache.sp"
#include "titan-items/invcache_filter.sp"
#include "titan-items/invcache_details.sp"
#include "titan-items/inspect.sp"
#include "titan-items/inspect_panel.sp"
#include "titan-items/chestcontents.sp"
#include "titan-items/sell.sp"
#include "titan-items/loadout.sp"
#include "titan-items/ragdolls.sp"
#include "titan-items/preview.sp"
#include "titan-items/store.sp"
#include "titan-items/trade.sp"
#include "titan-items/outpost.sp"
#include "titan-items/outpost_details.sp"
#include "titan-items/outpost_ads.sp"
#include "titan-items/chestoffer.sp"
#include "titan-items/paint.sp"

public Plugin myinfo =
{
	name = "Titan Items",
	author = "Titan",
	description = "Backpack, item inspect/sell, loadout and presets, previews, store hub, trade requests, Outpost listings and trade ads",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	CreateNative("TitanItems_AnnounceItem", Native_AnnounceItem);
	CreateNative("TitanItems_OfferChest", Native_OfferChest);
	CreateNative("TitanItems_GetUsedItem", Native_GetUsedItem);
	RegPluginLibrary(TITAN_ITEMS_LIBRARY);
	return APLRes_Success;
}

public void OnPluginStart()
{
	LoadTranslations("common.phrases");
	g_cvWebUrl = CreateConVar("titan_items_web_url", "https://titan.tf", "Website origin for item pages opened in the MOTD (no trailing slash).");
	g_hSuccessHud = CreateHudSynchronizer();
	g_fwdItemUse = new GlobalForward("TitanItems_OnItemUse", ET_Hook, Param_Cell, Param_String, Param_String, Param_String, Param_String);
	Backpack_Init();
	Loadout_Init();
	Preview_Init();
	Store_Init();
	Trade_Init();
	Outpost_Init();
	OutpostDetails_Init();
	OutpostAds_Init();
	AutoExecConfig(true, "titan-items");
}

public void OnAllPluginsLoaded()
{
	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bEffects = LibraryExists(TITAN_EFFECTS_LIBRARY);
	for (int client = 1; client <= MaxClients; client++)
	{
		Slots_Reset(client);
		if (g_bApi && Items_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Slots_Load(client);
			Loadout_AdoptSession(client);
			InvCache_OnPlayerLoaded(client, false); // plugin reload: prefetch again
		}
	}
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
	}
	else if (StrEqual(name, TITAN_EFFECTS_LIBRARY))
	{
		g_bEffects = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
	}
	else if (StrEqual(name, TITAN_EFFECTS_LIBRARY))
	{
		g_bEffects = false;
	}
}

public void OnMapStart()
{
	Trade_OnMapStart();
	OutpostAds_OnMapStart();
}

public void OnClientPutInServer(int client)
{
	Slots_Reset(client);
	MenuState fresh;
	strcopy(fresh.rolledSession, sizeof(fresh.rolledSession), g_Menu[client].rolledSession);
	g_Menu[client] = fresh;
	SelectedItem none;
	g_Selected[client] = none;
}

public void OnClientDisconnect(int client)
{
	Trade_OnClientDisconnect(client);
	Outpost_OnClientDisconnect(client);
	OutpostDetails_OnClientDisconnect(client);
	InvCache_OnDisconnect(client); // also on a map change: the pages stay for the same player
	Paint_OnClientDisconnect(client);
}

public void TitanAPI_OnPlayerUnloading(int client, bool mapChange)
{
	if (!mapChange)
	{
		InvCache_Drop(client); // the player left
	}
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Slots_Load(client);
	Loadout_OnPlayerLoaded(client);
	InvCache_OnPlayerLoaded(client, fromCache); // prefetch page 1: the first !inv is instant
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "loadout") || StrEqual(section, "settings"))
	{
		Slots_Load(client);
	}
	if (StrEqual(section, "loadout"))
	{
		Loadout_OnSectionUpdated(client);
	}
	if (StrEqual(section, "inventory") || StrEqual(section, "loadout"))
	{
		InvCache_Invalidate(client); // stale: served once more and refreshed behind
	}
}
