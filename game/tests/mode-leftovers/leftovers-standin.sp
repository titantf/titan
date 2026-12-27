// Stands in for the mode plugins of the Multi-Mod server in game/tests/mode-leftovers/mode-leftovers.sh, never on a live
// server. The test copies it to the file name of each plugin in settings.txt; it reads its own name and changes what that
// plugin changes, at the same moment, and puts nothing back. From the fourth second it also changes the players and adds
// an entity, again each second as a round start undoes it. As disabled/gscramble it only sends the command gScramble sends when it is unloaded.
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>
#include <tf2_stocks>

#define SETTINGS "cfg/leftovers.txt"

char g_sName[PLATFORM_MAX_PATH];
int g_iSeconds;

public Plugin myinfo = {
	name = "leftovers-standin",
	author = "Titan",
	description = "Changes the settings a game mode changes",
	version = "1.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	GetPluginFilename(INVALID_HANDLE, g_sName, sizeof(g_sName));
	ReplaceString(g_sName, sizeof(g_sName), "\\", "/");
	ReplaceString(g_sName, sizeof(g_sName), "disabled/", "");
	ReplaceString(g_sName, sizeof(g_sName), ".smx", "");
	Apply("start");
}

public void OnMapStart()
{
	Apply("map");
	g_iSeconds = 0;
	CreateTimer(1.0, Timer_Late, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public void OnConfigsExecuted()
{
	Apply("configs");
}

public void OnPluginEnd()
{
	if (StrEqual(g_sName, "gscramble"))
	{
		ServerCommand("mp_autoteambalance 1");
	}
}

public Action Timer_Late(Handle timer)
{
	if (StrEqual(g_sName, "gscramble"))
	{
		return Plugin_Stop;
	}
	if (++g_iSeconds < 4)
	{
		return Plugin_Continue;
	}
	Apply("late");
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!IsClientInGame(i) || !IsPlayerAlive(i))
		{
			continue;
		}
		SetEntityGravity(i, 0.3);
		SetEntityRenderMode(i, RENDER_TRANSCOLOR);
		SetEntityRenderColor(i, 255, 255, 255, 40);
		SetEntPropFloat(i, Prop_Data, "m_flLaggedMovementValue", 2.0);
		SetEntPropFloat(i, Prop_Send, "m_flModelScale", 0.5);
		SetEntProp(i, Prop_Data, "m_takedamage", 1);
		SetEntProp(i, Prop_Send, "m_iHideHUD", 8);
		TF2_AddCondition(i, TFCond_SpeedBuffAlly, TFCondDuration_Infinite);
	}
	if (!HasEntity())
	{
		int target = CreateEntityByName("info_target");
		if (target != -1)
		{
			DispatchKeyValue(target, "targetname", "leftover");
			DispatchSpawn(target);
		}
	}
	return Plugin_Continue;
}

bool HasEntity()
{
	char name[64];
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "info_target")) != -1)
	{
		GetEntPropString(entity, Prop_Data, "m_iName", name, sizeof(name));
		if (StrEqual(name, "leftover"))
		{
			return true;
		}
	}
	return false;
}

// The lines of settings.txt for this plugin and this moment.
void Apply(const char[] when)
{
	File file = OpenFile(SETTINGS, "r");
	if (file == null)
	{
		LogError("no %s", SETTINGS);
		return;
	}
	char line[256], field[5][64];
	while (file.ReadLine(line, sizeof(line)))
	{
		TrimString(line);
		if (line[0] == '\0' || line[0] == '#')
		{
			continue;
		}
		int at = 0;
		for (int i = 0; i < sizeof(field); i++)
		{
			int next = BreakString(line[at], field[i], sizeof(field[]));
			if (next == -1)
			{
				break;
			}
			at += next;
		}
		if (!StrEqual(field[0], g_sName) || !StrEqual(field[2], when))
		{
			continue;
		}
		ConVar cvar = FindConVar(field[3]);
		if (cvar == null)
		{
			LogError("TF2 has no %s", field[3]);
			continue;
		}
		cvar.SetString(field[4]);
	}
	delete file;
}
