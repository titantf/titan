// Test plugin of game/tests/farm-perks.sh (titantf/titan#1754): the bot "Farm Player" holds the attack button, and the
// time between two shots is what the game itself does, not what a plugin asked for. The bot "Farm Target" stands in for our
// own Steam account as a target (titantf/titan#1950), which titan-server knows on a real one. Never on a live server.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <tf2attributes>

#define SETTLE 1.6 // seconds until a weapon is out, and a minigun spins

char g_sLabel[64];
int g_iSlot;
int g_iClip = -1;        // the full clip of the weapon in hand
bool g_bReload;
float g_flFrom;          // 0.0 = nothing to do
float g_flUntil;
int g_iShots;
float g_flFirst;
float g_flLast;

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int err_max)
{
	CreateNative("Titan_IsFarmTarget", Native_IsFarmTarget);
	return APLRes_Success;
}

public any Native_IsFarmTarget(Handle plugin, int params)
{
	return IsNamed(GetNativeCell(1), "Farm Target");
}

public void OnPluginStart()
{
	CreateConVar("titan_idle", "1", "The Idle server's setting, titan-server's own on a real one."); // achievement_strange reads it
	RegServerCmd("fp_class", Command_Class);   // class number
	RegServerCmd("fp_shoot", Command_Shoot);   // slot, seconds, label
	RegServerCmd("fp_reload", Command_Reload); // slot, label
	RegServerCmd("fp_say", Command_Say);       // a console command of the player
	RegServerCmd("fp_leave", Command_Leave);
	RegServerCmd("fp_kill", Command_Kill);     // the player kills the target
	RegServerCmd("fp_away", Command_Away);     // the target leaves
	RegServerCmd("fp_attr", Command_Attr);     // "give": the player gets what a Mega Hulk or a boss has; then what is on them
	RegServerCmd("fp_look", Command_Look);     // where the player and the target are, and the room around the target
}

public void OnClientPutInServer(int client)
{
	SDKHook(client, SDKHook_WeaponCanSwitchTo, Hook_Switch);
}

/** A bot that sees an enemy takes out its first weapon, over and over, and then a bat never swings. */
public Action Hook_Switch(int client, int weapon)
{
	return g_flFrom != 0.0 && client == Player() && weapon != GetPlayerWeaponSlot(client, g_iSlot) ? Plugin_Handled : Plugin_Continue;
}

public void OnMapStart()
{
	char map[64];
	GetCurrentMap(map, sizeof(map));
	g_flFrom = 0.0;
	LogMessage("FP loaded %s", map);
}

bool IsNamed(int client, const char[] want)
{
	char name[MAX_NAME_LENGTH];
	return IsClientInGame(client) && GetClientName(client, name, sizeof(name)) && StrContains(name, want) != -1;
}

int Named(const char[] want)
{
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsNamed(i, want))
		{
			return i;
		}
	}
	LogMessage("FP no %s", want);
	return 0;
}

int Player()
{
	return Named("Farm Player");
}

public Action Command_Kill(int args)
{
	int client = Player(), target = Named("Farm Target");
	if (client != 0 && target != 0)
	{
		SDKHooks_TakeDamage(target, client, client, 5000.0, DMG_BULLET);
	}
	return Plugin_Handled;
}

public Action Command_Attr(int args)
{
	int client = Player();
	if (client == 0)
	{
		return Plugin_Handled;
	}
	if (args > 0)
	{
		TF2Attrib_SetByName(client, "fire rate bonus", 0.5);
		TF2Attrib_SetByName(client, "Reload time decreased", 0.5);
		TF2Attrib_SetByName(client, "move speed bonus", 1.5); // a value a float holds exactly: 1.3 is logged as 1.29
	}
	LogMessage("FP attr: fire %.2f reload %.2f speed %.2f", Attribute(client, "fire rate bonus"),
		Attribute(client, "Reload time decreased"), Attribute(client, "move speed bonus"));
	return Plugin_Handled;
}

/** 0.0 when it is not on the player. */
float Attribute(int client, char[] name)
{
	Address found = TF2Attrib_GetByName(client, name);
	return found == Address_Null ? 0.0 : TF2Attrib_GetValue(found);
}

public Action Command_Look(int args)
{
	int client = Player(), target = Named("Farm Target");
	if (client == 0 || target == 0)
	{
		return Plugin_Handled;
	}
	float mins[3] = { -25.0, -25.0, 0.0 };
	float maxs[3] = { 25.0, 25.0, 83.0 };
	float at[3], spot[3], end[3];
	char free[128], class[64];
	int group = -1;
	GetClientAbsOrigin(client, at);
	GetClientAbsOrigin(target, spot);
	spot[2] += 10.0;
	for (int turn = 0; turn < 12; turn++)
	{
		end = spot;
		end[0] += Cosine(DegToRad(turn * 30.0)) * 120.0;
		end[1] += Sine(DegToRad(turn * 30.0)) * 120.0;
		TR_TraceHullFilter(spot, end, mins, maxs, MASK_PLAYERSOLID, Filter_Map);
		Format(free, sizeof(free), "%s %.2f%s", free, TR_GetFraction(), TR_StartSolid() ? "!" : "");
		if (TR_DidHit() && class[0] == '\0')
		{
			GetEntityClassname(TR_GetEntityIndex(), class, sizeof(class));
			group = GetEntProp(TR_GetEntityIndex(), Prop_Send, "m_CollisionGroup");
		}
	}
	LogMessage("FP look: player %d alive %d at %.0f %.0f %.0f, target alive %d at %.0f %.0f %.0f, free%s, first hit %s (group %d)", client,
		IsPlayerAlive(client), at[0], at[1], at[2], IsPlayerAlive(target), spot[0], spot[1], spot[2] - 10.0, free, class, group);
	return Plugin_Handled;
}

public bool Filter_Map(int entity, int mask)
{
	return entity == 0 || entity > MaxClients;
}

public Action Command_Away(int args)
{
	int target = Named("Farm Target");
	if (target != 0)
	{
		KickClient(target, "test");
	}
	return Plugin_Handled;
}

public Action Command_Class(int args)
{
	int client = Player();
	if (client != 0)
	{
		TF2_SetPlayerClass(client, view_as<TFClassType>(GetCmdArgInt(1)), false, true);
		TF2_RespawnPlayer(client);
		TF2_RegeneratePlayer(client);
		SetEntProp(client, Prop_Data, "m_takedamage", 0); // its own rockets
	}
	return Plugin_Handled;
}

/** The weapon of `slot` in hand, full. False when there is none. */
bool Take(int client, int slot)
{
	int weapon = client != 0 && IsPlayerAlive(client) ? GetPlayerWeaponSlot(client, slot) : -1;
	if (weapon <= MaxClients)
	{
		LogMessage("FP no weapon in slot %d", slot);
		return false;
	}
	SetEntPropEnt(client, Prop_Send, "m_hActiveWeapon", weapon);
	g_iSlot = slot;
	g_iClip = GetEntProp(weapon, Prop_Send, "m_iClip1");
	g_iShots = 0;
	return true;
}

public Action Command_Shoot(int args)
{
	int client = Player();
	if (Take(client, GetCmdArgInt(1)))
	{
		GetCmdArg(3, g_sLabel, sizeof(g_sLabel));
		g_bReload = false;
		g_flFrom = GetGameTime() + SETTLE;
		g_flUntil = g_flFrom + GetCmdArgFloat(2);
	}
	return Plugin_Handled;
}

public Action Command_Reload(int args)
{
	int client = Player();
	if (Take(client, GetCmdArgInt(1)))
	{
		GetCmdArg(2, g_sLabel, sizeof(g_sLabel));
		g_bReload = true;
		g_flFrom = GetGameTime() + SETTLE;
		g_flUntil = g_flFrom + 12.0;
	}
	return Plugin_Handled;
}

public Action Command_Say(int args)
{
	char line[64];
	GetCmdArgString(line, sizeof(line));
	int client = Player();
	if (client != 0)
	{
		FakeClientCommand(client, "%s", line);
	}
	return Plugin_Handled;
}

public Action Command_Leave(int args)
{
	int client = Player();
	if (client != 0)
	{
		KickClient(client, "test");
	}
	return Plugin_Handled;
}

/** The game asks this once for each shot and swing. */
public Action TF2_CalcIsAttackCritical(int client, int weapon, char[] weaponname, bool &result)
{
	float now = GetGameTime();
	if (g_flFrom == 0.0 || g_bReload || now < g_flFrom || client != Player() || (g_iShots > 0 && now - g_flLast < 0.001))
	{
		return Plugin_Continue;
	}
	g_flFirst = g_iShots == 0 ? now : g_flFirst;
	g_flLast = now;
	g_iShots++;
	return Plugin_Continue;
}

public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon)
{
	// Bots stand still and do nothing of their own.
	buttons = 0;
	impulse = 0;
	weapon = 0;
	vel[0] = vel[1] = vel[2] = 0.0;
	if (g_flFrom == 0.0 || !IsPlayerAlive(client) || client != Player())
	{
		return Plugin_Changed;
	}
	angles[0] = -80.0;
	TeleportEntity(client, NULL_VECTOR, angles, NULL_VECTOR); // a bot shoots where its own head looks
	int held = GetPlayerWeaponSlot(client, g_iSlot);
	if (held <= MaxClients)
	{
		return Plugin_Changed;
	}
	SetEntPropEnt(client, Prop_Send, "m_hActiveWeapon", held);
	int type = GetEntProp(held, Prop_Send, "m_iPrimaryAmmoType");
	if (type > 0)
	{
		SetEntProp(client, Prop_Send, "m_iAmmo", 100, _, type);
	}
	if (g_bReload)
	{
		buttons = Reload(held);
	}
	else
	{
		buttons = IN_ATTACK;
		if (g_iClip > 0)
		{
			SetEntProp(held, Prop_Send, "m_iClip1", g_iClip); // shots only, no reload
		}
		if (GetGameTime() >= g_flUntil)
		{
			LogMessage("FP shots %s: %d shots, %.4f s apart", g_sLabel, g_iShots, g_iShots > 1 ? (g_flLast - g_flFirst) / float(g_iShots - 1) : 0.0);
			if (g_iShots == 0)
			{
				LogHeld(client, held);
			}
			g_flFrom = 0.0;
		}
	}
	return Plugin_Changed;
}

/** Why there was no shot at all. */
void LogHeld(int client, int held)
{
	char class[64];
	float at[3], now = GetGameTime();
	GetEntityClassname(held, class, sizeof(class));
	GetClientAbsOrigin(client, at);
	LogMessage("FP held %s at %.0f %.0f %.0f: the player may attack in %.2f s, the weapon in %.2f s, taunting %d, round %d", class,
		at[0], at[1], at[2], GetEntPropFloat(client, Prop_Send, "m_flNextAttack") - now,
		GetEntPropFloat(held, Prop_Send, "m_flNextPrimaryAttack") - now, TF2_IsPlayerInCondition(client, TFCond_Taunting),
		GameRules_GetRoundState());
}

/** An empty weapon until it is full again. */
int Reload(int weapon)
{
	float now = GetGameTime();
	if (now < g_flFrom)
	{
		return 0;
	}
	if (g_iShots == 0)
	{
		g_iShots = 1;
		g_flFirst = now;
		SetEntProp(weapon, Prop_Send, "m_iClip1", 0);
		return IN_RELOAD;
	}
	if (GetEntProp(weapon, Prop_Send, "m_iClip1") >= g_iClip || now >= g_flUntil)
	{
		LogMessage("FP reload %s: %d in %.4f s", g_sLabel, GetEntProp(weapon, Prop_Send, "m_iClip1"), now - g_flFirst);
		g_flFrom = 0.0;
		return 0;
	}
	return IN_RELOAD;
}
