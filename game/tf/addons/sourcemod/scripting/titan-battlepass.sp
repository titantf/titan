// titan-battlepass — battle pass in game (docs/game/ARCHITECTURE.md §10.1
// "titan-battlepass", §12 `battlepass`, §13 "quests-law").
//
// Battle-pass XP, the level-up loop and the level reward items are computed
// server-side (reward kernel `battlepassXp`, granted by quest / challenge /
// contract completions). This plugin shows the progress (`battlepass`
// snapshot section), the reward track (GET /api/game/v1/battlepass/current)
// and announces level-ups (`battlepass.levelUp` notice).
//
// Replaces titan/item/battlepass/{battlepass,function}.sp. The legacy
// purchase (5 000 gems, never registered and never charged) and the
// per-plugin XP / level writes are not ported: progress documents are
// created server-side on the first XP grant.
//
// Modules (titan-battlepass/*.sp): globals (section cache), menu (!battlepass,
// reward track), notices (level-up broadcast).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/version>
#include <titan/common/number>
#include <titan/site>
#include <titan/common/chat>
#include <titan/common/loading>

#include "titan-quests-law/shared.sp"
#include "titan-battlepass/globals.sp"
#include "titan-battlepass/menu.sp"
#include "titan-battlepass/notices.sp"

public Plugin myinfo =
{
	name = "Titan Battle Pass",
	author = "Titan",
	description = "Battle pass progress, reward track and level-up announcements",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Globals_Init();
	Menu_Init();
	for (int client = 1; client <= MaxClients; client++)
	{
		Cache_Reset(client);
		if (QL_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Cache_Load(client);
		}
	}
}

public void OnMapStart()
{
	PrecacheSound(BATTLEPASS_SOUND_LEVELUP, true);
}

public void OnClientDisconnect(int client)
{
	Cache_Reset(client);
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Cache_Load(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "battlepass"))
	{
		Cache_Load(client);
	}
}

public void TitanAPI_OnNotice(int client, const char[] kind, JSONObject data)
{
	if (StrEqual(kind, "battlepass.levelUp"))
	{
		Notices_LevelUp(client, data);
	}
}
