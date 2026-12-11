// titan-consumables — the 8 consumable slots (sm_c) and every consumable
// effect (docs/game/ARCHITECTURE.md §10.1 "titan-consumables", §13 "store").
//
// Replaces the legacy titan/item/type/consumable.sp + consumable/** (incl.
// stackofchests.sp and egg/basketofeggs.sp) and the consumable round / spawn /
// death hooks of titan/item/function/event.sp.
//
// Flow: the player picks a slot → local gating (game mode, alive, round,
// entity limit, per-effect rules, reanimate target) → `store.consume`
// (immediate, refused while offline). The server removes the unit, unequips
// the slot when needed and grants server-side rewards (stack of chests, basket
// of eggs, quest alter). The effect is applied from TitanAPI_OnEventResult
// only; when it can no longer be delivered (player dead, target respawned,
// round over, entity limit) the plugin emits `store.consume.undelivered` and
// the unit is refunded once.
//
// Modules (titan-consumables/*.sp): globals, gamemode, slots, results, aoe,
// player, world, bridge, reanimate, events, panel (titan-hud side panel:
// reanimator count and countdowns in FF2 / VSH).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/version>
#include <titan/common/stocks>
#include <titan/events/store>

#undef REQUIRE_PLUGIN
#include <titan/law>
#include <titan/hud>
#include <titan/chat>
#include <tf2attributes>

#include "titan-consumables/globals.sp"
#include "titan-consumables/gamemode.sp"
#include "titan-consumables/slots.sp"
#include "titan-consumables/aoe.sp"
#include "titan-consumables/player.sp"
#include "titan-consumables/world.sp"
#include "titan-consumables/bridge.sp"
#include "titan-consumables/reanimate.sp"
#include "titan-consumables/results.sp"
#include "titan-consumables/events.sp"
#include "titan-consumables/panel.sp"

public Plugin myinfo =
{
	name = "Titan Consumables",
	author = "Titan",
	description = "Consumable slots and effects (server-authoritative consume)",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Globals_Init();
	Gamemode_Init();
	Slots_Init();
	Player_Init();
	Reanimate_Init();
	Events_Init();

	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bLaw = LibraryExists("titan-law");
	g_bChat = LibraryExists("titan-chat");
	g_bAttrib = LibraryExists("tf2attributes");
	g_bHud = LibraryExists("titan-hud");
	if (g_bApi)
	{
		for (int client = 1; client <= MaxClients; client++)
		{
			if (Cons_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
			{
				Slots_Load(client);
			}
		}
	}
}

public void OnPluginEnd()
{
	Aoe_RemoveAll();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			Player_RemoveLight(client);
		}
	}
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
	}
	else if (StrEqual(name, "titan-law"))
	{
		g_bLaw = true;
	}
	else if (StrEqual(name, "titan-chat"))
	{
		g_bChat = true;
	}
	else if (StrEqual(name, "tf2attributes"))
	{
		g_bAttrib = true;
	}
	else if (StrEqual(name, "titan-hud"))
	{
		g_bHud = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
	}
	else if (StrEqual(name, "titan-law"))
	{
		g_bLaw = false;
	}
	else if (StrEqual(name, "titan-chat"))
	{
		g_bChat = false;
	}
	else if (StrEqual(name, "tf2attributes"))
	{
		g_bAttrib = false;
	}
	else if (StrEqual(name, "titan-hud"))
	{
		g_bHud = false;
	}
}

public void OnMapStart()
{
	Globals_OnMapStart();
	Reanimate_OnMapStart();
}

public void OnClientDisconnect(int client)
{
	Aoe_ResetClient(client);
	Player_ResetClient(client);
	Reanimate_ResetClient(client);
	Slots_ResetClient(client);
}

public void OnEntityDestroyed(int entity)
{
	Player_OnEntityDestroyed(entity);
}

public void OnGameFrame()
{
	Player_OnGameFrame();
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Slots_Load(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "loadout") || StrEqual(section, "inventory"))
	{
		Slots_Load(client);
	}
}

public void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64,
                                   TitanEventStatus status, const char[] code, JSONObject result)
{
	if (StrEqual(type, TITAN_EV_STORE_CONSUME))
	{
		Results_OnConsume(eventId, steamId64, status, code, result);
	}
	else if (StrEqual(type, TITAN_EV_STORE_CONSUME_UNDELIVERED))
	{
		Results_OnRefund(steamId64, status, code);
	}
}

public void TitanAPI_OnNotice(int client, const char[] kind, JSONObject data)
{
	if (client > 0 && StrEqual(kind, "store.gift"))
	{
		Results_OnGift(client, data);
	}
}
