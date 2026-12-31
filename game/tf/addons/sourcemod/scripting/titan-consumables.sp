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
// delivered (dead, round over, entity limit), `store.consume.undelivered` refunds it once.
//
// Modules (titan-consumables/*.sp): globals, gamemode, slots, results, results_keep (unfinished uses, for a restart), aoe,
// player, player_rules, designer, world, nuke, bridge, reanimate, events, panel (titan-hud side panel:
// reanimator count and countdowns in FF2 / VSH), and the #930 batch: takeover
// ("latest use takes over" claims), encore (Encore Ticket, with titan-effects'
// REM), ballot (Map Ballot), horsemann (Horsemann Egg), party (Party Popper),
// and batch 2: deflator (Deflator, tiny heads via player.sp's frame loop),
// dud (Dud Nuke, the Nuke warning with confetti instead of damage) and weather
// (Weather Machine, snow, ash, fog or a storm through titan-seasonal's optional natives).
// Batch 3 (#935): medal (Medal Shower, floor XP badges through titan-supply),
// pinata (Piñata, supply chest loot through titan-supply), megaphone (Chat
// Megaphone, the next chat line on everyone's screen) and potato (Hot Potato,
// confetti only); titan-supply's natives are optional (<titan/supply>). simon (#1245) is Simon
// Says, a start of titan-missions' Titan.TF says. partyitems: conga, balloon, trivia, zombies.
// crumpkin (#891): the Crumpkin Patch, crit pumpkins through titan-supply all year.
// legendegg (#1075): the seven Legend Eggs hatch a legend through titan-legends'
// optional natives (<titan/legends>), which own every egg rule.
// Golden Key (the next chest rolls twice), Party Pack and Contract Booster are server-side: the plugin
// only calls them out on success and shows the server's refusal otherwise (results.sp).
// slender (#1731): when items work in a Slender Fortress round, the rules of the
// Entry and Escape Ticket and the look whether a ticket did its job.
// MvM items (#1074, #295): cashpack (MvM Cash Packs, credits once per wave after
// the server confirms) and tourticket (MvM Tour Ticket, armed for the mission
// and consumed for its bonus on mvm_mission_complete).
// giftapult (#276): server-side; the API gives a random other player a chest as
// the user's gift, the plugin drops the present on them and announces it.
// #271 / #1340: classswap (Change Class, a new class in place without the
// respawn), warp (Random Teleport, next to a random player outside spawn rooms), rtdall (Chaos RTD,
// Same RTD and Necro Smash Everyone, server-wide RTD rolls through sm_forcertd with a shared cooldown)
// and giant (Giant Yourself, twice the size for a minute).
// armageddon (#267): the map-wide Nuke, on nuke.sp's path and cooldown.
// colossus and colossus_look (#286, #1906): Royal Titan and Mega Hulk, giants with
// a huge health pool, their power and their colour, started and ended by giant.sp.
// luck (#292, #293, #278, #269): Struck by Lightning, Team Criticals, Lucky RTD
// and Cash Magnet (floor loot through titan-supply), after the server confirms.
// spectacle (#285, #281, #275): Royal Delivery and Loot Radar (titan-supply's
// natives) and Emote Enlarger (titan-effects' native), plus the shared gate and
// clean-up of spinwheel (#291): Spin the Wheel, TF2's own Wheel of Fate.
// royaleemote (#287): Royale Emotes, a TF2 effect of the player's choice around all their emotes (titan-effects' natives).
// finale (#1382): the Grand Finale, RTD's Firework perk on everyone alive, once per map, on the rtdall path and cooldown.
// fireworks (#1979): the Fireworks Show, a minute of fireworks over the whole map, played by titan-seasonal.
// summon (#288, #283): the shared gate and clean-up of saxton (the Saxton Hale
// Egg, a guest bot of titan-legends; in MvM a robot of the wave, saxton_mvm) and
// botspawner (bots for the user's team).
// spells and spells_paint (#1681): TF2's cosmetic Halloween spells, on until the
// player has left our servers for ten minutes (player section `spells`).
// fieldgear (#289): the Shield (TF2's projectile shield in front of the user), plus the shared gate and clean-up of the next three.
// launchpad (#277): a pad that throws players up without fall damage.
// nextdeath (#268, #284, #1252): Call of Sentry, Rise from the Dead and the Grave
// Surprise, armed first and consumed at the user's next real death in a running round.
// conjure (#290, #270, #279, #266): Spell Caller, Chain Lightning, Meteor Shower
// and Air Dive, called by fieldgear's gate, apply and clean-up.
// showdown (#274): Showdown, a 1v1 the other player has to accept: the ask, the
// limits and the start (showdown), the fight and its winner (showdown_fight),
// who can hurt, heal or push whom (showdown_guard). Not the casino's duels.
// playerboss and playerboss_* (#1229, #1904): the "Be the X" items, a boss both teams fight.
// trick (#280, #273, #294): Mirror, Black Hole and Time Controller, called the same way.
// extras (#935): Duck Rain (duckrain), Moon Boots (moonboots), Buddy Bond (buddy) and
// Fireworks Finale (roundfire), Kill Feed Glow (killglow), Haunt Ticket (haunt) and the Mini Monoculus (minieye), called the same way.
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
#include <titan/disguise>
#include <titan/common/plural>
#include <titan/common/hudplace>
#include <titan/events/store>
#include <titan/perf>
#include <titan/item-effects>
#include <titan/spells>
#include <titan/spell-throw>

#undef REQUIRE_PLUGIN
#include <titan/law>
#include <titan/hud>
#include <titan/chat>
#include <titan/effects>
#include <titan/seasonal>
#include <titan/supply>
#include <titan/legends>
#include <titan/robot-kind>
#include <titan/items>
#include <basecomm>
#include <tf2attributes>
#include <titan/economy>
#include <titan/nopay>
#include <titan/afk>
#include <titan/slender>
#include <titan/pets>

#include "titan-consumables/globals.sp"
#include "titan-consumables/gamemode.sp"
#include "titan-consumables/slender.sp"
#include "titan-consumables/slots.sp"
#include "titan-consumables/slots_menu.sp"
#include "titan-consumables/slots_rules.sp"
#include "titan-consumables/slots_emit.sp"
#include "titan-consumables/failchance.sp"
#include "titan-consumables/aoe.sp"
#include "titan-consumables/player.sp"
#include "titan-consumables/designer.sp"
#include "titan-consumables/player_rules.sp"
#include "titan-consumables/disguise.sp"
#include "titan-consumables/world.sp"
#include "titan-consumables/nuke.sp"
#include "titan-consumables/armageddon.sp"
#include "titan-consumables/bridge.sp"
#include "titan-consumables/reanimate.sp"
#include "titan-consumables/takeover.sp"
#include "titan-consumables/encore.sp"
#include "titan-consumables/ballot.sp"
#include "titan-consumables/horsemann.sp"
#include "titan-consumables/party.sp"
#include "titan-consumables/fieldgear.sp"
#include "titan-consumables/launchpad.sp"
#include "titan-consumables/nextdeath.sp"
#include "titan-consumables/nextdeath_sentry.sp"
#include "titan-consumables/conjure.sp"
#include "titan-consumables/conjure_storm.sp"
#include "titan-consumables/extras.sp"
#include "titan-consumables/duckrain.sp"
#include "titan-consumables/moonboots.sp"
#include "titan-consumables/buddy.sp"
#include "titan-consumables/roundfire.sp"
#include "titan-consumables/killglow.sp"
#include "titan-consumables/haunt.sp"
#include "titan-consumables/minieye.sp"
#include "titan-consumables/trick.sp"
#include "titan-consumables/trick_blackhole.sp"
#include "titan-consumables/trick_rewind.sp"
#include "titan-consumables/deflator.sp"
#include "titan-consumables/dud.sp"
#include "titan-consumables/weather.sp"
#include "titan-consumables/medal.sp"
#include "titan-consumables/crumpkin.sp"
#include "titan-consumables/pinata.sp"
#include "titan-consumables/megaphone.sp"
#include "titan-consumables/trivia_questions.sp"
#include "titan-consumables/trivia.sp"
#include "titan-consumables/potato.sp"
#include "titan-consumables/simon.sp"
#include "titan-consumables/conga.sp"
#include "titan-consumables/balloon.sp"
#include "titan-consumables/cashpack.sp"
#include "titan-consumables/tourticket.sp"
#include "titan-consumables/legendegg.sp"
#include "titan-consumables/zombies.sp"
#include "titan-consumables/partyitems.sp"
#include "titan-consumables/giftapult.sp"
#include "titan-consumables/classswap.sp"
#include "titan-consumables/warp.sp"
#include "titan-consumables/rtdall.sp"
#include "titan-consumables/finale.sp"
#include "titan-consumables/fireworks.sp"
#include "titan-consumables/giant.sp"
#include "titan-consumables/colossus.sp"
#include "titan-consumables/colossus_look.sp"
#include "titan-consumables/luck.sp"
#include "titan-consumables/royaleemote.sp"
#include "titan-consumables/spectacle.sp"
#include "titan-consumables/spinwheel.sp"
#include "titan-consumables/showdown_guard.sp"
#include "titan-consumables/showdown.sp"
#include "titan-consumables/showdown_fight.sp"
#include "titan-consumables/summon.sp"
#include "titan-consumables/saxton.sp"
#include "titan-consumables/saxton_mvm.sp"
#include "titan-consumables/botspawner.sp"
#include "titan-consumables/spells.sp"
#include "titan-consumables/spells_paint.sp"
#include "titan-consumables/playerboss_state.sp"
#include "titan-consumables/playerboss_powers.sp"
#include "titan-consumables/playerboss_merasmus.sp"
#include "titan-consumables/playerboss_horsemann.sp"
#include "titan-consumables/playerboss_controls.sp"
#include "titan-consumables/playerboss.sp"
#include "titan-consumables/playerboss_body.sp"
#include "titan-consumables/results_known.sp"
#include "titan-consumables/results_keep.sp"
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
	Results_Init();
	Gamemode_Init();
	Slots_Init();
	Player_Init();
	Disguise_Init();
	Reanimate_Init();
	Events_Init();
	Nuke_Init();
	World_Init();
	Takeover_Init();
	Ballot_Init();
	Megaphone_Init();
	CashPack_Init();
	PartyItems_Init(); // and the Hot Potato
	TourTicket_Init();
	Luck_Init();
	Spectacle_Init();
	Showdown_Init();
	Giant_Init();
	Field_Init();
	Summon_Init();
	Spells_Init();
	PlayerBoss_Init();
	Slender_Init();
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
				Results_RefundLeft(client);
				if (!TitanAPI_IsPlayerFromCache(client))
				{
					Spells_Load(client);
				}
			}
		}
	}
}

public void OnPluginEnd()
{
	Aoe_RemoveAll();
	TitanSpots_Cleanup(); // the Horsemann Egg's nav script entity
	Luck_RemoveAll();
	RoyaleEmote_RemoveAll();
	Spectacle_RemoveAll();
	Showdown_RemoveAll();
	Giant_RemoveAll();
	Field_RemoveAll();
	Summon_RemoveAll();
	Spells_RemoveAll();
	PlayerBoss_RemoveAll();
	PartyItems_OnPluginEnd();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			Titan_DisguiseReset(client);
			Player_OnPluginEnd(client);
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
	else if (StrEqual(name, TITAN_LEGENDS_LIBRARY))
	{
		PlayerBoss_RemoveAll(); // nobody keeps the rules of a neutral boss any more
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
	Luck_OnMapEnd();
	Spectacle_OnMapEnd();
	Showdown_OnMapEnd();
	Giant_OnMapEnd();
	Field_OnMapEnd();
	PlayerBoss_OnMapEnd();
	Summon_OnMapEnd();
	Globals_OnMapEnd();
}

public void OnConfigsExecuted()
{
	Ballot_OnConfigsExecuted();
}

public void OnClientDisconnect(int client)
{
	Results_OnLeaving(client, false); // when titan-api has not asked for it yet
	Titan_DisguiseReset(client);
	Aoe_ResetClient(client);
	Player_ResetClient(client);
	Reanimate_ResetClient(client);
	TourTicket_ResetClient(client);
	Luck_ResetClient(client);
	Spectacle_ResetClient(client);
	Showdown_ResetClient(client);
	Zombies_ResetClient(client);
	Giant_ResetClient(client);
	Field_ResetClient(client);
	PlayerBoss_ResetClient(client);
	Summon_ResetClient(client);
	Spells_ResetClient(client);
	FailChance_ResetClient(client);
	Slots_ResetClient(client);
}

public void OnEntityDestroyed(int entity)
{
	Player_OnEntityDestroyed(entity);
}

/** TF2's action key uses the power of a player boss or casts the spell of a Spell Caller; else it does what it always did. */
public Action OnClientCommandKeyValues(int client, KeyValues kv)
{
	return PlayerBoss_OnKey(client, kv) || Conjure_OnKey(client, kv) ? Plugin_Handled : Plugin_Continue;
}

public void OnPlayerRunCmdPost(int client, int buttons)
{
	PlayerBoss_OnButtons(client, buttons);
	Slender_KeepGravity(client);
}

public Action TF2_CalcIsAttackCritical(int client, int weapon, char[] weaponname, bool &result)
{
	PlayerBoss_OnSwing(client);
	return Plugin_Continue;
}

public void OnGameFrame()
{
	Player_OnGameFrame();
}

public void TF2_OnConditionAdded(int client, TFCond condition)
{
	if (Titan_DisguiseHides(condition))
	{
		Disguise_Hide(client);
	}
	Titan_DisguiseOnCondition(client, condition, true);
	Player_OnConditionAdded(client, condition);
	Showdown_OnConditionAdded(client, condition);
}

public void TF2_OnConditionRemoved(int client, TFCond condition)
{
	Titan_DisguiseOnCondition(client, condition, false);
	Player_OnConditionRemoved(client, condition);
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Slots_Load(client);
	Results_RefundLeft(client);
	if (!fromCache)
	{
		Spells_Load(client); // a saved copy may be from an older session
	}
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
	if (StrEqual(section, "spells"))
	{
		Spells_Load(client);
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
	else if (StrEqual(type, TITAN_EV_STORE_SHOWDOWN_WIN))
	{
		Showdown_OnResult(steamId64, status, code, result);
	}
	else if (StrEqual(type, TITAN_EV_STORE_BUDDY))
	{
		Buddy_OnResult(steamId64, status, code);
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
