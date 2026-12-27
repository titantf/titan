// Writes down the state of a TF2 server for game/tests/mode-leftovers/mode-leftovers.sh, never on a live server:
// "leftovers_snap <label>" writes every cvar, the loaded plugins, one player and the stand-ins' entity to
// tf/leftovers/<label>.txt, a name, a tab and a value on each line. On every map it says "LO READY <map>" when the
// configs have run and its own fake player stands on the map.
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>
#include <tf2_stocks>

#define DUMMY "Leftover"
#define READY_FIRST 8  // seconds: the stand-ins change the players from the fourth
#define READY_LAST 25

int g_iSeconds;

public Plugin myinfo = {
	name = "leftovers-probe",
	author = "Titan",
	description = "Writes down all cvars and one player",
	version = "1.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	RegServerCmd("leftovers_snap", Command_Snap);
}

public void OnMapStart()
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	PrintToServer("LO MAP %s", map);
}

public void OnConfigsExecuted()
{
	g_iSeconds = 0;
	CreateTimer(1.0, Timer_Ready, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_Ready(Handle timer)
{
	g_iSeconds++;
	int client = FindDummy();
	if (client == 0)
	{
		CreateFakeClient(DUMMY);
	}
	else if (!IsPlayerAlive(client))
	{
		if (GetClientTeam(client) < 2)
		{
			ChangeClientTeam(client, 2);
		}
		TF2_SetPlayerClass(client, TFClass_Soldier);
		TF2_RespawnPlayer(client);
	}
	if (g_iSeconds < READY_FIRST || (g_iSeconds < READY_LAST && (client == 0 || !IsPlayerAlive(client))))
	{
		return Plugin_Continue;
	}
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	PrintToServer("LO READY %s", map);
	return Plugin_Stop;
}

int FindDummy()
{
	char name[MAX_NAME_LENGTH];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && IsFakeClient(i) && GetClientName(i, name, sizeof(name)) && StrEqual(name, DUMMY))
		{
			return i;
		}
	}
	return 0;
}

public Action Command_Snap(int args)
{
	char label[64], path[PLATFORM_MAX_PATH];
	GetCmdArg(1, label, sizeof(label));
	FormatEx(path, sizeof(path), "leftovers/%s.txt", label);
	File file = OpenFile(path, "w");
	if (file == null)
	{
		LogError("cannot write %s", path);
		return Plugin_Handled;
	}
	WriteCvars(file);
	WritePlugins(file);
	WritePlayer(file);
	WriteEntities(file);
	delete file;
	PrintToServer("LO SNAP %s", label);
	return Plugin_Handled;
}

void WriteCvars(File file)
{
	char name[128], value[512];
	bool command;
	int flags;
	Handle list = FindFirstConCommand(name, sizeof(name), command, flags);
	if (list == null)
	{
		LogError("no list of cvars");
		return;
	}
	do
	{
		// Passwords and the addresses of the machine stay out of the public artifact.
		ConVar cvar = null;
		if (!command && !(flags & FCVAR_PROTECTED) && !StrEqual(name, "ip") && !StrEqual(name, "hostip"))
		{
			cvar = FindConVar(name);
		}
		if (cvar != null)
		{
			cvar.GetString(value, sizeof(value));
			ReplaceString(value, sizeof(value), "\t", " ");
			ReplaceString(value, sizeof(value), "\n", " ");
			file.WriteLine("%s\t%s", name, value);
			cvar.GetDefault(value, sizeof(value));
			ReplaceString(value, sizeof(value), "\t", " ");
			ReplaceString(value, sizeof(value), "\n", " ");
			file.WriteLine("default:%s\t%s", name, value);
		}
	}
	while (FindNextConCommand(list, name, sizeof(name), command, flags));
	delete list;
}

void WritePlugins(File file)
{
	char name[PLATFORM_MAX_PATH];
	Handle list = GetPluginIterator();
	while (MorePlugins(list))
	{
		Handle plugin = ReadPlugin(list);
		if (GetPluginStatus(plugin) == Plugin_Running)
		{
			GetPluginFilename(plugin, name, sizeof(name));
			file.WriteLine("plugin:%s\trunning", name);
		}
	}
	delete list;
}

void WritePlayer(File file)
{
	int client = FindDummy();
	if (client == 0 || !IsPlayerAlive(client))
	{
		file.WriteLine("player:alive\tno");
		return;
	}
	file.WriteLine("player:alive\tyes");
	file.WriteLine("player:gravity\t%.2f", GetEntityGravity(client));
	file.WriteLine("player:speed\t%.2f", GetEntPropFloat(client, Prop_Data, "m_flLaggedMovementValue"));
	file.WriteLine("player:size\t%.2f", GetEntPropFloat(client, Prop_Send, "m_flModelScale"));
	file.WriteLine("player:damage\t%d", GetEntProp(client, Prop_Data, "m_takedamage"));
	file.WriteLine("player:hidden hud\t%d", GetEntProp(client, Prop_Send, "m_iHideHUD"));
	file.WriteLine("player:color\t%x", GetEntProp(client, Prop_Send, "m_clrRender"));
	file.WriteLine("player:speed boost\t%d", TF2_IsPlayerInCondition(client, TFCond_SpeedBuffAlly));
}

void WriteEntities(File file)
{
	char name[64];
	int entity = -1, count;
	while ((entity = FindEntityByClassname(entity, "info_target")) != -1)
	{
		GetEntPropString(entity, Prop_Data, "m_iName", name, sizeof(name));
		if (StrEqual(name, "leftover"))
		{
			count++;
		}
	}
	file.WriteLine("entity:leftover\t%d", count);
}
