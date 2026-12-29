#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>

// For modes-scenes of game/tests/plugin-cost.sh (plugin-cost/modes.sh), on that server only. modes.py reads its lines.
//
//   pcm_change      a changelevel follows on the same line. Says when the new map is up, and for WATCH seconds each time
//                   the server stands still for STILL ms or more. The time between two frames is 15 ms
//   pcm_list        each loaded plugin with its status (0: it runs)
//   pcm_say <mode>  one line for the report: the map, who plays, and the plugins that the packs have loaded

#define STILL 0.040
#define WATCH 65.0

bool g_bWatch;
bool g_bFirst;     // no frame of the new map yet
float g_flFrom;    // when the change was asked for
float g_flUp;      // OnMapStart of the new map, 0 before it
float g_flLast;    // the last frame

public Plugin myinfo = { name = "Titan test: modes", author = "Titan", description = "How long a change of the mode takes", version = "1.0.0", url = "https://titan.tf" };

public void OnPluginStart()
{
	RegServerCmd("pcm_change", Command_Change);
	RegServerCmd("pcm_list", Command_List);
	RegServerCmd("pcm_say", Command_Say);
}

Action Command_Change(int args)
{
	g_flFrom = g_flLast = GetEngineTime();
	g_flUp = 0.0;
	g_bFirst = false;
	g_bWatch = true;
	return Plugin_Handled;
}

public void OnMapStart()
{
	if (!g_bWatch)
	{
		return;
	}
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	g_flUp = GetEngineTime();
	g_bFirst = true;
	PrintToServer("PCM up %s %.2f", map, g_flUp - g_flFrom);
}

public void OnGameFrame()
{
	if (!g_bWatch)
	{
		return;
	}
	float now = GetEngineTime();
	// The first frame of a map ends the loading. What follows OnMapStart in it counts for the new map.
	float still = now - (g_bFirst ? g_flUp : g_flLast);
	if (still >= STILL)
	{
		PrintToServer("PCM still %s %.1f %.2f", g_flUp > 0.0 ? "new" : "old", still * 1000.0, now - (g_flUp > 0.0 ? g_flUp : g_flFrom));
	}
	g_bFirst = false;
	g_flLast = now;
	g_bWatch = now - g_flFrom < WATCH;
}

Action Command_List(int args)
{
	char file[PLATFORM_MAX_PATH];
	int count;
	Handle all = GetPluginIterator();
	while (MorePlugins(all))
	{
		Handle plugin = ReadPlugin(all);
		GetPluginFilename(plugin, file, sizeof(file));
		PrintToServer("PCM plugin %s %d", file, GetPluginStatus(plugin));
		count++;
	}
	delete all;
	PrintToServer("PCM listed %d", count);
	return Plugin_Handled;
}

Action Command_Say(int args)
{
	char mode[32], map[PLATFORM_MAX_PATH], file[PLATFORM_MAX_PATH], packs[700];
	GetCmdArg(1, mode, sizeof(mode));
	GetCurrentMap(map, sizeof(map));
	int players, alive;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && GetClientTeam(client) >= 2)
		{
			players++;
			alive += IsPlayerAlive(client) ? 1 : 0;
		}
	}
	Handle all = GetPluginIterator();
	while (MorePlugins(all))
	{
		Handle plugin = ReadPlugin(all);
		GetPluginFilename(plugin, file, sizeof(file));
		if (GetPluginStatus(plugin) == Plugin_Running && ReplaceString(file, sizeof(file), "disabled/", ""))
		{
			ReplaceString(file, sizeof(file), ".smx", "");
			Format(packs, sizeof(packs), "%s %s", packs, file);
		}
	}
	delete all;
	PrintToServer("PCS adds: mode %s on %s, %d players, %d alive, %d edicts. Plugins of the packs:%s", mode, map, players, alive, GetEntityCount(), packs);
	return Plugin_Handled;
}
