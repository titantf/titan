// vshbots_move: walks the bots of a VS Saxton Hale / Freak Fortress round. An invisible BLU flag follows
// the boss and a RED one sits on the RED player nearest to it, so TFBots go for the other team's flag:
// RED bots chase the boss, a bot boss chases the players. A bot boss who starts in a pit under the arena
// (vsh_crevice_b5) is put on the map's launcher, which throws him up, and steered onto the floor (titantf/titan#3707). Needs vshbots_logic (the archive's plugin).
// The old titan plugin (myst, "Titan.TF - VSH/FF2 Bots: Movement", 1.0, after tRololo312312's VSH bots,
// AlliedModders 2298623), ported to the SourceMod 1.12 compiler with one fix (titantf/titan#626): it
// looked vshbots_logic up by the file name "vshbots_logic.smx", which never matches a plugin loaded from
// plugins/disabled/freakfortress or plugins/disabled/deathrun, so it always stopped itself on load.
// setup-addons.sh builds it into both folders.
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <titan/version>
#include <sdktools>
#include <sdkhooks>

#define LOGIC "vshbots_logic.smx"
#define PIT_DEPTH 800.0 // this far under the nearest player there is no way up on foot
#define PIT_WAIT 5.0

#define LAUNCH_TIME 6.0
#define SIDE_SPEED 400.0

float g_flInPit[MAXPLAYERS + 1]; // since when, 0 when not
float g_flLaunched[MAXPLAYERS + 1]; // when he was put on a launcher, 0 when he has landed
float g_vecOver[MAXPLAYERS + 1][3]; // the push over that launcher, and where it pushes to
float g_vecSide[MAXPLAYERS + 1][3];

public Plugin myinfo =
{
	name        = "Titan.TF - VSH/FF2 Bots: Movement",
	author      = "myst",
	description = "",
	version     = TITAN_VERSION,
	url         = ""
};

public void OnAllPluginsLoaded()
{
	if (!LogicRunning())
	{
		SetFailState("logic plugin for these bots is not loaded!");
	}
}

// vshbots_logic.smx in any folder of plugins/: the file name is relative to plugins/.
bool LogicRunning()
{
	char file[PLATFORM_MAX_PATH];
	int len = strlen(LOGIC);
	bool found = false;
	Handle iter = GetPluginIterator();
	while (!found && MorePlugins(iter))
	{
		Handle plugin = ReadPlugin(iter);
		GetPluginFilename(plugin, file, sizeof(file));
		int at = strlen(file) - len;
		found = at >= 0 && StrEqual(file[at], LOGIC, false)
			&& (at == 0 || file[at - 1] == '/' || file[at - 1] == '\\')
			&& GetPluginStatus(plugin) == Plugin_Running;
	}
	delete iter;
	return found;
}

public void OnPluginStart()
{
	HookEvent("arena_round_start", RoundStarted);
}

public void OnMapStart()
{
	for (int client = 0; client <= MAXPLAYERS; client++)
	{
		g_flInPit[client] = 0.0;
		g_flLaunched[client] = 0.0;
	}
	CreateTimer(0.1, MoveTimer, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action OnFlagTouch(int point, int client)
{
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i))
		{
			return Plugin_Handled;
		}
	}
	return Plugin_Continue;
}

public void RoundStarted(Event event, const char[] name, bool dontBroadcast)
{
	CreateTimer(1.0, SpawnBlueFlag);
	CreateTimer(1.0, SpawnRedFlag);
	CreateTimer(2.0, FindFlag);
}

void SpawnFlag(int team)
{
	int flag = CreateEntityByName("item_teamflag");
	if (IsValidEntity(flag))
	{
		DispatchKeyValue(flag, "trail_effect", "0");
		DispatchKeyValue(flag, "ReturnTime", "1");
		DispatchKeyValue(flag, "flag_model", "models/empty.mdl");
		DispatchSpawn(flag);
		SetEntProp(flag, Prop_Send, "m_iTeamNum", team);
	}
}

public Action SpawnBlueFlag(Handle timer)
{
	SpawnFlag(3);
	return Plugin_Stop;
}

public Action SpawnRedFlag(Handle timer)
{
	SpawnFlag(2);
	return Plugin_Stop;
}

public Action FindFlag(Handle timer)
{
	int ent = -1;
	while ((ent = FindEntityByClassname(ent, "item_teamflag")) != INVALID_ENT_REFERENCE)
	{
		SDKHook(ent, SDKHook_StartTouch, OnFlagTouch);
		SDKHook(ent, SDKHook_Touch, OnFlagTouch);
	}
	return Plugin_Stop;
}

// Moves every flag of one team to pos.
void MoveFlags(int team, const float pos[3])
{
	int ent = -1;
	while ((ent = FindEntityByClassname(ent, "item_teamflag")) != INVALID_ENT_REFERENCE)
	{
		if (GetEntProp(ent, Prop_Send, "m_iTeamNum") == team)
		{
			TeleportEntity(ent, pos, NULL_VECTOR, NULL_VECTOR);
		}
	}
}

public Action MoveTimer(Handle timer)
{
	float origin[3], closest[3];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || !IsPlayerAlive(client) || GetClientTeam(client) != 3)
		{
			continue;
		}
		GetClientAbsOrigin(client, origin);
		MoveFlags(3, origin);
		if (g_flLaunched[client] != 0.0)
		{
			SteerAside(client, origin);
		}
		int target = ClosestEnemy(origin, client);
		if (target != -1)
		{
			GetClientAbsOrigin(target, closest);
			MoveFlags(2, closest);
			if (IsFakeClient(client))
			{
				LeavePit(client, origin, closest);
			}
		}
	}
	return Plugin_Continue;
}

// Puts a bot boss who stands far below the nearest player for some seconds on a launcher of the map.
void LeavePit(int client, const float origin[3], const float enemy[3])
{
	if (enemy[2] - origin[2] < PIT_DEPTH || !(GetEntityFlags(client) & FL_ONGROUND))
	{
		g_flInPit[client] = 0.0;
		return;
	}
	if (g_flInPit[client] == 0.0)
	{
		g_flInPit[client] = GetGameTime();
		return;
	}
	if (GetGameTime() - g_flInPit[client] < PIT_WAIT)
	{
		return;
	}
	g_flInPit[client] = 0.0;
	float pad[3];
	if (FindLauncher(origin, pad, g_vecOver[client], g_vecSide[client]))
	{
		g_flLaunched[client] = GetGameTime();
		pad[2] += 4.0;
		TeleportEntity(client, pad, NULL_VECTOR, { 0.0, 0.0, 0.0 });
		LogMessage("The bot boss was in a pit and is put on the launcher at %.0f %.0f %.0f", pad[0], pad[1], pad[2]);
	}
}

// The push over the launcher is weak: a player steers onto the floor beside the shaft, a bot falls back down. So once
// he is out of the shaft he flies the way that push points, until he lands.
void SteerAside(int client, const float origin[3])
{
	bool out = origin[2] > g_vecOver[client][2] - 120.0;
	if (!IsFakeClient(client) || GetGameTime() - g_flLaunched[client] > LAUNCH_TIME || (out && GetEntityFlags(client) & FL_ONGROUND))
	{
		g_flLaunched[client] = 0.0;
		return;
	}
	if (out)
	{
		float velocity[3];
		GetEntPropVector(client, Prop_Data, "m_vecAbsVelocity", velocity);
		velocity[0] = g_vecSide[client][0] * SIDE_SPEED;
		velocity[1] = g_vecSide[client][1] * SIDE_SPEED;
		TeleportEntity(client, NULL_VECTOR, NULL_VECTOR, velocity);
	}
}

// The nearest launcher with a second trigger_push over it, which points at the floor beside the shaft.
bool FindLauncher(const float origin[3], float pad[3], float top[3], float side[3])
{
	char name[64];
	float at[3], over[3];
	float nearest = -1.0;
	int ent = -1;
	while ((ent = FindEntityByClassname(ent, "trigger_multiple")) != -1)
	{
		GetEntPropString(ent, Prop_Data, "m_iName", name, sizeof(name));
		if (StrContains(name, "launcher_trigger") != 0)
		{
			continue;
		}
		GetEntPropVector(ent, Prop_Data, "m_vecAbsOrigin", at);
		float distance = GetVectorDistance(origin, at);
		if (nearest >= 0.0 && distance >= nearest)
		{
			continue;
		}
		int push = -1;
		while ((push = FindEntityByClassname(push, "trigger_push")) != -1)
		{
			GetEntPropVector(push, Prop_Data, "m_vecAbsOrigin", over);
			if (over[2] - at[2] > PIT_DEPTH && FloatAbs(over[0] - at[0]) <= 64.0 && FloatAbs(over[1] - at[1]) <= 64.0)
			{
				nearest = distance;
				pad = at;
				top = over;
				GetEntPropVector(push, Prop_Data, "m_vecPushDir", side);
				break;
			}
		}
	}
	return nearest >= 0.0;
}

// The nearest living player of another team, or -1.
int ClosestEnemy(const float center[3], int client)
{
	float pos[3];
	float distance = -1.0;
	int closest = -1;
	int team = GetClientTeam(client);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i == client || !IsClientInGame(i) || !IsPlayerAlive(i) || GetClientTeam(i) == team)
		{
			continue;
		}
		GetClientAbsOrigin(i, pos);
		float d = GetVectorDistance(center, pos);
		if (distance == -1.0 || d < distance)
		{
			distance = d;
			closest = i;
		}
	}
	return closest;
}
