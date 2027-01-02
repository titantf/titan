// titan-economy — XP, levels, currencies and career stats in game
// (docs/game/ARCHITECTURE.md §6, §10.1 "titan-economy", §13 "economy").
//
// Replaces the legacy titan/progression/{function,event,stock,supercharge}.sp,
// titan/currency/*, titan/round.sp, titan/dailyraid.sp,
// titan/item/function/credit.sp and the balance/networth/economy commands of
// titan/item/function/command.sp (its bank command was retired with the bank).
//
// The plugin never computes a real value (§1.7): it reports BASE milli-XP per
// reason (`xp:<reason>` counters, `:afk` while idle, `:afkVictim` for a kill
// or assist on an AFK human) and career stats
// (`stat:<key>` counts, `amount:<key>` damage / healing / credits) through titan-api; the server applies boosts, level-ups,
// level-up rewards and the time-based gem / lucky coin / XP drops (derived
// from playtime). Everything shown here (multipliers, XP estimates, drop
// notices) is display only, read from the snapshot and the bootstrap `boosts`.
//
// Modules (titan-economy/*.sp): globals, gamemode, display,
// boosts (display mirror, sm_boosts, daily raid), boosts_cheat (the Double XP code, #264),
// boosts-server (the boost level of the server, #6311), awards, natives,
// progression (kills/rounds/waves), multikill (double, triple and quad kills, #348), stats (season board stats: damage,
// healing, headshots, buildings, captures, #472), round, supercharge, levelup (also the
// rebirth notice), levelreward (the rewards and their panel), levelchest (what was in a chest that opens by itself, #7029), levels (who reached a new level, #5080), rebirth (!rebirth), breakthroughs (#150: streaks that pay XP),
// wallet (drop notices + commands),
// botlevel (#55: bots on PvP maps level up just for show, never sent to the API).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#undef REQUIRE_PLUGIN
#include <titan/chat>
#define REQUIRE_PLUGIN
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/level>
#include <titan/mvm-cash>
#include <titan/supercharge>
#include <titan/version>
#include <titan/nopay>
#include <titan/common/aot-side>
#include <titan/common/contract-hint>
#include <titan/common/fit>
#include <titan/common/hudnews>
#include <titan/common/loading>
#include <titan/common/stocks>
#include <titan/common/tag>
#include <titan/common/wrap>
#include <titan/events/economy>

#undef REQUIRE_PLUGIN
#include <titan/economy>
#include <titan/law>
#include <titan/hud>
#include <titan/legends>
#include <titan/items>
#include <titan/afk>
#include <titan/autoplay>
#include <titan/playerboss>
#include <titan/slender>
#include <titan/stafftest>

#include "titan-economy/pure.sp"
#include "titan-economy/globals.sp"
#include "titan-economy/gamemode.sp"
#include "titan-economy/display.sp"
#include "titan-economy/boosts_cheat.sp"
#include "titan-economy/boosts.sp"
#include "titan-economy/boosts-join.sp"
#include "titan-economy/boosts-server-pure.sp"
#include "titan-economy/boosts-server.sp"
#include "titan-economy/awards.sp"
#include "titan-economy/natives.sp"
#include "titan-economy/multikill.sp"
#include "titan-economy/progression.sp"
#include "titan-economy/stats.sp"
#include "titan-economy/round.sp"
#include "titan-economy/supercharge.sp"
#include "titan-economy/levels-pure.sp"
#include "titan-economy/levels.sp"
#include "titan-economy/levelup.sp"
#include "titan-economy/levelchest.sp"
#include "titan-economy/levelreward.sp"
#include "titan-economy/rebirth.sp"
#include "titan-economy/breakthroughs.sp"
#include "titan-economy/wallet.sp"
#include "titan-economy/botlevel.sp"

public Plugin myinfo =
{
	name = "Titan Economy",
	author = "Titan",
	description = "XP, levels, currencies and career stats (server-authoritative)",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	Natives_Register();
	Progression_MarkOptional();
	TitanSlender_MarkOptional();
	Titan_MarkAotOptional();
	RegPluginLibrary("titan-economy");
	return APLRes_Success;
}

public void OnPluginStart()
{
	LoadTranslations("common.phrases"); // FindTarget of !bal <player>
	Progression_Init();
	Stats_Init();
	Round_Init();
	Wallet_Init();
	Boosts_Init();
	Rebirth_Init();
	Breakthroughs_Init();
	TitanNews_Init(); // one for all news of this plugin, so a newer text takes the place of an older one (#2854)
	BotLevel_Init();
	LogMessage("titan-economy: players who level up together share one chat line (#5080)");

	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bLaw = LibraryExists("titan-law");
	g_bHud = LibraryExists("titan-hud");

	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && !IsFakeClient(client))
		{
			Player_Reset(client);
			if (g_bApi && TitanAPI_IsPlayerLoaded(client))
			{
				Player_Cache(client);
			}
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
	else if (StrEqual(name, "titan-hud"))
	{
		g_bHud = false;
	}
}

public void OnMapStart()
{
	Round_OnMapStart();
	Supercharge_OnMapStart();
	Wallet_OnMapStart();
	Boosts_OnMapStart();
	LevelUp_Precache();
	Stats_OnMapStart();
	Breakthroughs_OnMapStart();
}

public void OnPluginEnd()
{
	Levels_Flush();
}

public void OnMapEnd()
{
	Levels_Flush();
	Awards_OnMapEnd();
}

public void OnClientPutInServer(int client)
{
	Player_Reset(client);
	LevelChest_Reset(client);
	Boosts_JoinReset(client);
	Rebirth_Reset(client);
	BotLevel_Reset(client);
	MultiKill_Reset(client);
	Stats_OnClientPutInServer(client);
	Breakthroughs_OnClientPutInServer(client);
}

public void OnClientDisconnect(int client)
{
	Stats_OnDisconnect(client);
	Player_Reset(client);
	LevelChest_Reset(client);
	Rebirth_Reset(client);
	BotLevel_Reset(client);
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Player_Cache(client);
	Boosts_ShowOnJoin(client);
}

/** Last chance to send the damage and healing that added up since the last flush. */
public void TitanAPI_OnPlayerUnloading(int client, bool mapChange)
{
	Stats_Flush(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "wallet"))
	{
		Wallet_OnUpdated(client);
	}
	else if (StrEqual(section, "profile"))
	{
		Player_CacheProfile(client);
	}
	else if (StrEqual(section, "season"))
	{
		Player_CacheSeason(client, g_bLoaded[client]);
	}
	else if (StrEqual(section, "limits"))
	{
		Player_CacheLimits(client);
	}
	else if (StrEqual(section, "settings"))
	{
		Player_CacheSettings(client);
	}
}

public void TitanAPI_OnBootstrap()
{
	Boosts_OnBootstrap();
	Breakthroughs_OnBootstrap();
}

public void TitanAPI_OnNotice(int client, const char[] kind, JSONObject data)
{
	if (StrEqual(kind, "economy.levelUp"))
	{
		LevelUp_OnNotice(client, data);
	}
	else if (StrEqual(kind, "economy.levelReward"))
	{
		LevelUp_OnReward(client, data);
	}
	else if (StrEqual(kind, "economy.rebirth"))
	{
		LevelUp_OnRebirth(client, data);
	}
	else if (StrEqual(kind, "economy.welcomeBoost") && data != null && data.HasKey("opened"))
	{
		LevelChest_OnOpened(client, data);
	}
	else if (StrEqual(kind, "economy.welcomeBoost"))
	{
		Boosts_OnWelcome(client, data);
	}
	else if (StrEqual(kind, "economy.breakthrough"))
	{
		Breakthroughs_OnNotice(client, data);
	}
}
