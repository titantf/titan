// titan-consumables — the 8 consumable slots (sm_c) and every consumable
// effect (docs/game/ARCHITECTURE.md §10.1 "titan-consumables", §13 "store").
//
// Replaces the legacy titan/item/type/consumable.sp + consumable/** (incl.
// stackofchests.sp and egg/basketofeggs.sp) and the consumable round / spawn /
// death hooks of titan/item/function/event.sp.
//
// Flow: the player picks a slot → local gating (game mode, alive, round,
// entity limit, per-effect rules, reanimate target; every refusal says why and
// is logged to logs/titan-consumables.log, #39) → `store.consume` (durable,
// no deadline for client-side items; server-side ones need the API). The server removes the unit, unequips
// the slot when needed and grants server-side rewards (stack of chests, basket
// of eggs, quest alter). Client-side effects run when the consume is queued,
// from the local count (#41: no backend wait; a refusal gives the unit back);
// server-side ones run from TitanAPI_OnEventResult. When an effect cannot be
// delivered (player dead, target respawned, round over, entity limit) the
// plugin emits `store.consume.undelivered` and the unit is refunded once.
//
// Modules (titan-consumables/*.sp): globals, gamemode, slots, results, aoe,
// player, world, nuke, bridge, reanimate, events, panel (titan-hud side panel:
// reanimator count and countdowns in FF2 / VSH), and the #930 batch: takeover
// ("latest use takes over" claims), encore (Encore Ticket, with titan-effects'
// REM), ballot (Map Ballot), horsemann (Horsemann Egg), party (Party Popper),
// and batch 2: deflator (Deflator, tiny heads via player.sp's frame loop),
// dud (Dud Nuke, the Nuke warning with confetti instead of damage) and weather
// (Weather Machine, snow, ash, fog or a storm through titan-seasonal's optional natives).
// Batch 3 (#935): medal (Medal Shower, floor XP badges through titan-supply),
// pinata (Piñata, supply chest loot through titan-supply), megaphone (Chat
// Megaphone, the next chat line on everyone's screen) and potato (Hot Potato,
// confetti only); titan-supply's natives are optional (<titan/supply>).
// legendegg (#1075): the seven Legend Eggs hatch a legend through titan-legends'
// optional natives (<titan/legends>), which own every egg rule.
// The Golden Key is server-side: the next chest rolls twice. Party Pack and
// Contract Booster are API-only too: the plugin only calls them out on success
// and shows the server's refusal otherwise (results.sp).
// MvM items (#1074, #295): cashpack (MvM Cash Packs, credits once per wave after
// the server confirms) and tourticket (MvM Tour Ticket, armed for the mission
// and consumed for its bonus on mvm_mission_complete).
// giftapult (#276): server-side; the API gives a random other player a chest as
// the user's gift, the plugin drops the present on them and announces it.
// #271 / #1340: classswap (Change Class, a new class in place without the
// respawn), warp (Random Teleport, next to a random player outside spawn
// rooms), rtdall (Chaos RTD, Same RTD and Necro Smash Everyone, server-wide
// RTD rolls through sm_forcertd with a shared cooldown) and giant (Giant
// Yourself, twice the size for a minute).
// finale (#1382): the Grand Finale, RTD's Firework perk on every living
// player at once, once per map, on the rtdall path and cooldown.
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
#include <titan/hidden>
#include <titan/common/plural>
#include <titan/events/store>
#include <titan/perf>
#include <titan/item-effects>

#undef REQUIRE_PLUGIN
#include <titan/law>
#include <titan/hud>
#include <titan/chat>
#include <titan/effects>
#include <titan/seasonal>
#include <titan/supply>
#include <titan/legends>
#include <titan/items>
#include <basecomm>
#include <tf2attributes>
#include <titan/afk>

#include "titan-consumables/globals.sp"
#include "titan-consumables/gamemode.sp"
#include "titan-consumables/slots.sp"
#include "titan-consumables/slots_rules.sp"
#include "titan-consumables/slots_emit.sp"
#include "titan-consumables/aoe.sp"
#include "titan-consumables/player.sp"
#include "titan-consumables/world.sp"
#include "titan-consumables/nuke.sp"
#include "titan-consumables/bridge.sp"
#include "titan-consumables/reanimate.sp"
#include "titan-consumables/takeover.sp"
#include "titan-consumables/encore.sp"
#include "titan-consumables/ballot.sp"
#include "titan-consumables/horsemann.sp"
#include "titan-consumables/party.sp"
#include "titan-consumables/deflator.sp"
#include "titan-consumables/dud.sp"
#include "titan-consumables/weather.sp"
#include "titan-consumables/medal.sp"
#include "titan-consumables/pinata.sp"
#include "titan-consumables/megaphone.sp"
#include "titan-consumables/potato.sp"
#include "titan-consumables/cashpack.sp"
#include "titan-consumables/tourticket.sp"
#include "titan-consumables/legendegg.sp"
#include "titan-consumables/giftapult.sp"
#include "titan-consumables/classswap.sp"
#include "titan-consumables/warp.sp"
#include "titan-consumables/rtdall.sp"
#include "titan-consumables/finale.sp"
#include "titan-consumables/giant.sp"
#include "titan-consumables/results.sp"
#include "titan-consumables/results_refund.sp"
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
	Nuke_Init();
	World_Init();
	Takeover_Init();
	Ballot_Init();
	Megaphone_Init();
	Potato_Init();
	CashPack_Init();
	TourTicket_Init();
	Giant_Init();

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
	TitanSpots_Cleanup(); // the Horsemann Egg's nav script entity
	Giant_RemoveAll();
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
	Encore_OnMapStart();
	Ballot_OnMapStart();
	Deflator_OnMapStart();
	Weather_OnMapStart();
}

public void OnMapEnd()
{
	TourTicket_OnMapEnd();
	Giant_OnMapEnd();
}

public void OnConfigsExecuted()
{
	Ballot_OnConfigsExecuted();
}

public void OnClientDisconnect(int client)
{
	Aoe_ResetClient(client);
	Player_ResetClient(client);
	Reanimate_ResetClient(client);
	TourTicket_ResetClient(client);
	Giant_ResetClient(client);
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

public void TF2_OnConditionAdded(int client, TFCond condition)
{
	Player_OnConditionAdded(client, condition);
}

public void TF2_OnConditionRemoved(int client, TFCond condition)
{
	Player_OnConditionRemoved(client, condition);
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Slots_Load(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "inventory"))
	{
		Slots_OnInventory(client); // the units this server spent are in the snapshot now
	}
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
	else if (StrEqual(type, TITAN_EV_STORE_USE))
	{
		// titan-store's cheat code results: a Big Heads code blocks the Deflator.
		Deflator_OnUseResult(status, result);
	}
}

public void TitanAPI_OnNotice(int client, const char[] kind, JSONObject data)
{
	if (client > 0 && StrEqual(kind, "store.gift"))
	{
		if (!Giftapult_OnGift(client, data))
		{
			Results_OnGift(client, data);
		}
	}
}
