// workshopbrowserstrip: a workshop map shows in the server list under its plain name (cp_example), not as
// workshop/cp_example.ugc123456. After "Workshop Mapname Stripper" 1.0.0 by Techno, which set the name in every
// frame on every map (titantf/titan#3969). TF2 sends its own name again from time to time, so this sets it once a
// second, and only on a map whose two names differ. Built by setup.sh when TITAN_HUB_PLUGINS names it.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/version>
#undef REQUIRE_EXTENSIONS
#include <SteamWorks>

char g_sName[PLATFORM_MAX_PATH];

public Plugin myinfo =
{
	name = "Workshop Mapname Stripper",
	author = "Techno, titan.tf",
	description = "Workshop maps show in the server list under their plain name",
	version = TITAN_VERSION,
	url = "https://github.com/titantf/titan"
};

public void OnMapStart()
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	if (!GetMapDisplayName(map, g_sName, sizeof(g_sName)) || StrEqual(map, g_sName))
	{
		return;
	}
	if (GetFeatureStatus(FeatureType_Native, "SteamWorks_SetMapName") != FeatureStatus_Available)
	{
		LogMessage("SteamWorks is not here: the server list shows %s", map);
		return;
	}
	SteamWorks_SetMapName(g_sName);
	CreateTimer(1.0, Timer_Name, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_Name(Handle timer)
{
	SteamWorks_SetMapName(g_sName);
	return Plugin_Continue;
}
