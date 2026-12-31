#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdkhooks>
#include <sdktools>
#include <tf2_stocks>

// For ff2-scenes of game/tests/plugin-cost.sh (plugin-cost/ff2.sh), on that server only. ff2.sh loads it when Freak
// Fortress 2 runs already.
//
//   pcf_boss <name> <dead> <rage> <fire> <lives>   a new round with this boss, "PCF ready" when it is as asked:
//        dead    so many RED players are dead from the start: some rages bring them back on the side of the boss
//        rage    0 never, 1 from damage as in play, 2 every RAGE_EVERY seconds
//        fire    -1 the boss never attacks, 0 as the bot likes, 1 he fires his first weapon all the time
//        lives   so many times, every LIFE_EVERY seconds, what he does when he loses a life
//   pcf_none     a round without FF2: one player on BLU, all others on RED
//   pcf_rounds <0 | 1>  each round is won ROUND_SECONDS after it begins, so that one round start follows the other
//   pcf_count    says every 15 seconds what is on the map; the lines are in the report (scenes.py takes "PCS adds")
//
// Nobody dies in a round, so that each moment that is measured has the same number of players.

#define FF2_RUNS 1
#define PLAYERS 30       // of 32: that many live when a round begins
#define RAGE_EVERY 8.0
#define LIFE_EVERY 15.0
#define RETRY 75.0
#define TRIES 4
#define COUNTS 4
#define COUNT_EVERY 15.0

enum { Rage_Never = 0, Rage_Play, Rage_Often }

native int FF2_GetBossIndex(int client);
native int FF2_GetRoundState();
native bool FF2_GetBossSpecial(int boss, char[] name, int length, int meaning = 0);
native float FF2_GetBossCharge(int boss, int slot);
native void FF2_SetBossCharge(int boss, int slot, float value);
native void FF2R_DoBossSlot(int client, int low, int high);

bool g_bWait;   // for the round that was asked for
bool g_bPlay;   // it runs
bool g_bNone;   // without FF2
char g_sBoss[64];
int g_iDead;
int g_iRage;
int g_iFire;
int g_iLives;
int g_iTries;
float g_flAsked;
float g_flRage;
float g_flLife;
int g_iStep;
int g_iBlue;    // userid of the one on BLU without FF2
bool g_bBoss[MAXPLAYERS + 1];
int g_iHealth[MAXPLAYERS + 1];
float g_flCharge[MAXPLAYERS + 1];
int g_iRages;
int g_iRockets;
int g_iCounts;
float g_flCount;

#include "ff2-rounds.inc"

public Plugin myinfo = { name = "Titan test: Freak Fortress 2", author = "Titan", description = "Rounds with a full server for the cost of plugins", version = "1.0.0", url = "https://titan.tf" };

public APLRes AskPluginLoad2(Handle self, bool late, char[] error, int length)
{
	MarkNativeAsOptional("FF2_GetBossIndex");
	MarkNativeAsOptional("FF2_GetRoundState");
	MarkNativeAsOptional("FF2_GetBossSpecial");
	MarkNativeAsOptional("FF2_GetBossCharge");
	MarkNativeAsOptional("FF2_SetBossCharge");
	MarkNativeAsOptional("FF2R_DoBossSlot");
	return APLRes_Success;
}

public void OnPluginStart()
{
	RegServerCmd("pcf_boss", Command_Boss);
	RegServerCmd("pcf_none", Command_None);
	Rounds_Init();
	RegServerCmd("pcf_count", Command_Count);
	CreateTimer(0.1, Timer_Step, _, TIMER_REPEAT);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			OnClientPutInServer(client);
		}
	}
}

public void OnClientPutInServer(int client)
{
	g_bBoss[client] = false;
	SDKHook(client, SDKHook_OnTakeDamageAlive, OnDamage);
}

bool HasFF2()
{
	return GetFeatureStatus(FeatureType_Native, "FF2_GetRoundState") == FeatureStatus_Available
		&& GetFeatureStatus(FeatureType_Native, "FF2R_DoBossSlot") == FeatureStatus_Available;
}

/** The number of this boss in the round, or -1. */
int Boss(int client)
{
	return HasFF2() ? FF2_GetBossIndex(client) : -1;
}

Action Command_Boss(int args)
{
	char value[16], name[64];
	GetCmdArg(1, g_sBoss, sizeof(g_sBoss));
	GetCmdArg(2, value, sizeof(value));
	g_iDead = StringToInt(value);
	GetCmdArg(3, value, sizeof(value));
	g_iRage = StringToInt(value);
	GetCmdArg(4, value, sizeof(value));
	g_iFire = StringToInt(value);
	GetCmdArg(5, value, sizeof(value));
	g_iLives = StringToInt(value);
	if (!HasFF2())
	{
		PrintToServer("PCF FF2 does not run");
		return Plugin_Handled;
	}
	for (int number = 0; FF2_GetBossSpecial(number, name, sizeof(name), 1); number++)
	{
		if (StrEqual(name, g_sBoss))
		{
			ServerCommand("sm_cvar ff2_game_raids 0; ff2_override #%d", number);
			ServerExecute();
			Ask(false);
			return Plugin_Handled;
		}
	}
	PrintToServer("PCF no boss is called %s", g_sBoss);
	return Plugin_Handled;
}

Action Command_None(int args)
{
	g_iDead = 0;
	g_iRage = Rage_Play;
	g_iFire = 0;
	g_iLives = 0;
	Ask(true);
	return Plugin_Handled;
}

void Ask(bool none)
{
	g_bRounds = false;
	g_bNone = none;
	g_bPlay = false;
	g_bWait = true;
	g_iTries = 0;
	g_iCounts = 0;
	FindConVar("mp_bonusroundtime").IntValue = 5;
	NewRound();
}

/** The round that runs is won, as in play; when none runs, the game begins one, or the wait for players ends first. */
void NewRound()
{
	g_flAsked = GetGameTime();
	RoundState now = GameRules_GetRoundState();
	if (GameRules_GetProp("m_bInWaitingForPlayers", 1) == 0 && (now == RoundState_Stalemate || now == RoundState_RoundRunning))
	{
		int master = FindEntityByClassname(-1, "team_control_point_master");
		if (master == -1)
		{
			master = CreateEntityByName("team_control_point_master");
			DispatchSpawn(master);
			AcceptEntityInput(master, "Enable");
		}
		SetVariantInt(3);
		AcceptEntityInput(master, "SetWinner");
	}
	else if (g_iTries > 0)
	{
		ServerCommand("mp_restartgame_immediate 1");
	}
}

bool RoundRuns()
{
	return GameRules_GetRoundState() == RoundState_Stalemate && GameRules_GetProp("m_bInWaitingForPlayers", 1) == 0
		&& (g_bNone || (HasFF2() && FF2_GetRoundState() == FF2_RUNS));
}

int Alive(int team = 0)
{
	int count;
	for (int client = 1; client <= MaxClients; client++)
	{
		count += IsClientInGame(client) && IsPlayerAlive(client) && (team == 0 || GetClientTeam(client) == team) ? 1 : 0;
	}
	return count;
}

/** The names of the living bosses, and whether the one that was asked for is one of them. */
bool Bosses(char[] names, int length, int &count)
{
	char name[64];
	bool found;
	names[0] = '\0';
	count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		int boss = IsClientInGame(client) && IsPlayerAlive(client) ? Boss(client) : -1;
		if (boss >= 0 && FF2_GetBossSpecial(boss, name, sizeof(name), 0))
		{
			found = found || StrEqual(name, g_sBoss);
			Format(names, length, "%s%s%s", names, count++ > 0 ? " + " : "", name);
		}
	}
	return found;
}

void Wait()
{
	if (GetGameTime() < g_flAsked + 3.0) // the round before may still be ending
	{
		return;
	}
	if (g_bNone)
	{
		Teams();
	}
	char names[128];
	int bosses;
	if (RoundRuns() && Alive() >= PLAYERS && (g_bNone ? Alive(3) == 1 : Bosses(names, sizeof(names), bosses)))
	{
		Begin();
		PrintToServer("PCF ready %s", g_bNone ? "without FF2" : names);
	}
	else if (GetGameTime() > g_flAsked + RETRY)
	{
		PrintToServer("PCF no round: TF2 %d, FF2 %d, %d alive, bosses %s", view_as<int>(GameRules_GetRoundState()), HasFF2() ? FF2_GetRoundState() : -1, Alive(), names);
		if (++g_iTries >= TRIES)
		{
			g_bWait = false;
			return;
		}
		NewRound();
	}
}

/** Without FF2: the teams of a round with a boss. */
void Teams()
{
	int blue = GetClientOfUserId(g_iBlue);
	for (int client = 1; client <= MaxClients && blue == 0; client++)
	{
		if (IsClientInGame(client) && GetClientTeam(client) >= 2)
		{
			blue = client;
			g_iBlue = GetClientUserId(client);
		}
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || GetClientTeam(client) < 2)
		{
			continue;
		}
		int team = client == blue ? 3 : 2;
		if (GetClientTeam(client) != team)
		{
			SetEntProp(client, Prop_Send, "m_lifeState", 2); // no death
			ChangeClientTeam(client, team);
		}
		if (!IsPlayerAlive(client))
		{
			TF2_RespawnPlayer(client);
		}
	}
}

void Begin()
{
	int dead;
	for (int client = 1; client <= MaxClients; client++)
	{
		g_bBoss[client] = false;
		g_flCharge[client] = 0.0;
		if (!IsClientInGame(client) || !IsPlayerAlive(client))
		{
			continue;
		}
		g_bBoss[client] = Boss(client) >= 0;
		g_iHealth[client] = GetClientHealth(client);
		if (!g_bBoss[client] && GetClientTeam(client) == 2 && dead < g_iDead)
		{
			ForcePlayerSuicide(client);
			dead++;
		}
	}
	g_bWait = false;
	g_bPlay = true;
	g_flRage = GetGameTime() + 2.0;
	g_flLife = GetGameTime() + LIFE_EVERY;
}

Action Timer_Step(Handle timer)
{
	bool second = ++g_iStep % 10 == 0;
	if (g_bWait && second)
	{
		Wait();
	}
	Rounds_Step(second);
	if (!g_bPlay)
	{
		return Plugin_Continue;
	}
	float now = GetGameTime();
	bool rage = g_iRage == Rage_Often && now >= g_flRage;
	if (rage)
	{
		g_flRage = now + RAGE_EVERY;
	}
	bool life = g_iLives > 0 && now >= g_flLife;
	if (life)
	{
		g_flLife = now + LIFE_EVERY;
		g_iLives--;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!g_bBoss[client] || !IsClientInGame(client) || !IsPlayerAlive(client))
		{
			continue;
		}
		int boss = Boss(client);
		if (boss >= 0)
		{
			Charge(client, boss, rage);
			if (life)
			{
				FF2R_DoBossSlot(client, -1, -1);
			}
		}
	}
	if (second)
	{
		KeepAlive();
	}
	if (g_iCounts > 0 && now >= g_flCount)
	{
		g_iCounts--;
		g_flCount = now + COUNT_EVERY;
		Say();
	}
	return Plugin_Continue;
}

/** FF2 lets a bot use his rage as soon as it is full, which empties it. */
void Charge(int client, int boss, bool fill)
{
	float charge = FF2_GetBossCharge(boss, 0);
	if (g_iRage != Rage_Never && g_flCharge[client] - charge > 50.0)
	{
		g_iRages++;
	}
	if (g_iRage == Rage_Never || fill)
	{
		charge = fill ? 100.0 : 0.0;
		FF2_SetBossCharge(boss, 0, charge);
	}
	g_flCharge[client] = charge;
}

void KeepAlive()
{
	int resource = GetPlayerResourceEntity();
	int dead;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client))
		{
			continue;
		}
		if (!IsPlayerAlive(client))
		{
			if (GetClientTeam(client) == 2 && ++dead > g_iDead)
			{
				TF2_RespawnPlayer(client);
			}
			continue;
		}
		int most = g_bBoss[client] ? g_iHealth[client] : resource == -1 ? 0 : GetEntProp(resource, Prop_Send, "m_iMaxHealth", _, client);
		if (GetClientHealth(client) < (g_bBoss[client] ? most / 10 * 9 : most / 2))
		{
			SetEntityHealth(client, most);
		}
	}
}

Action OnDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	if (!g_bPlay || damage < float(GetClientHealth(victim)))
	{
		return Plugin_Continue;
	}
	damage = 0.0;
	return Plugin_Changed;
}

public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon)
{
	if (!g_bPlay || g_iFire == 0 || !g_bBoss[client] || !IsPlayerAlive(client))
	{
		return Plugin_Continue;
	}
	if (g_iFire < 0)
	{
		buttons &= ~(IN_ATTACK | IN_ATTACK2 | IN_ATTACK3 | IN_RELOAD);
		return Plugin_Changed;
	}
	buttons |= IN_ATTACK;
	int first = GetPlayerWeaponSlot(client, 0);
	if (first != -1 && first != GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon"))
	{
		weapon = first;
	}
	return Plugin_Changed;
}

public void OnEntityCreated(int entity, const char[] classname)
{
	if (g_bPlay && strncmp(classname, "tf_projectile_", 14) == 0)
	{
		SDKHook(entity, SDKHook_SpawnPost, OnProjectile);
	}
}

void OnProjectile(int entity)
{
	int owner = GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity");
	if (owner > 0 && owner <= MaxClients && g_bBoss[owner])
	{
		g_iRockets++;
	}
}

Action Command_Count(int args)
{
	g_iRages = 0;
	g_iRockets = 0;
	g_iCounts = COUNTS;
	g_flCount = 0.0;
	return Plugin_Handled;
}

void Say()
{
	char class[64], names[128], file[PLATFORM_MAX_PATH];
	int bosses, all, projectiles, particles, flags, plugins;
	bool bots;
	Bosses(names, sizeof(names), bosses);
	for (int entity = 1, max = GetMaxEntities(); entity < max; entity++)
	{
		if (!IsValidEdict(entity))
		{
			continue;
		}
		all++;
		GetEntityClassname(entity, class, sizeof(class));
		projectiles += strncmp(class, "tf_projectile_", 14) == 0 ? 1 : 0;
		particles += StrEqual(class, "info_particle_system") ? 1 : 0;
		flags += StrEqual(class, "item_teamflag") ? 1 : 0;
	}
	Handle iterator = GetPluginIterator();
	while (MorePlugins(iterator))
	{
		Handle plugin = ReadPlugin(iterator);
		GetPluginFilename(plugin, file, sizeof(file));
		if (StrContains(file, "freakfortress") == -1 || GetPluginStatus(plugin) != Plugin_Running)
		{
			continue;
		}
		if (StrContains(file, "vshbots") == -1)
		{
			plugins++;
		}
		else if (StrContains(file, "vshbots_move") != -1)
		{
			bots = true;
		}
	}
	delete iterator;
	ConVar stress = FindConVar("sv_stressbots");
	PrintToServer("PCS adds: boss %s, alive RED %d and BLU %d (%d bosses), so far %d rages and %d projectiles of the bosses, now %d projectiles, %d particle systems, %d entities, %d team flags; %d FF2 plugins, vshbots_move %s, snapshots for bots %s",
		bosses > 0 ? names : "none", Alive(2), Alive(3), bosses, g_iRages, g_iRockets, projectiles, particles, all, flags, plugins,
		bots ? "runs" : "OFF", stress != null && stress.BoolValue ? "on" : "OFF");
}
