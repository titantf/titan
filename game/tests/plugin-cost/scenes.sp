#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2_stocks>
#include <profiler>

// For the scenes of game/tests/plugin-cost.sh (titantf/titan#3370): makes the busiest moments of a server.
//
//   pcs_mission <name>   the MvM mission to play
//   pcs_wave <n | last>  goes to that wave; plugin-cost.sp starts it (pc_wave)
//   pcs_buy <0 | 1>      the bots on RED buy upgrades all the time, the way a click in the menu does, and each order is timed
//   pcs_battle <0 | 1>   everybody fires all the time, 16 sentry guns stand among them, and everybody burns and bleeds
//   pcs_kills <n> [m]    in MvM: up to n robots a second die by the hand of a player on RED while more than m are out of their
//                        spawn room, everybody fires, and RED stays alive
//   pcs_bosses <n>       so many Slender Fortress bosses walk the map at once
//   pcs_nav <0 | 1>     TF2 works out its navigation data again every 9 seconds, as it does after a door or a won wave
//   pcs_rounds <0 | 1>  a team wins every 12 seconds and the next round starts 5 seconds later
//   pcs_on <0 | 1>       says every second what is on the map
//   pcs_net <seconds>    counts the sounds, effects and texts that go out to players (net.inc)

native bool SF2_IsRunning();
native int SF2_GetRoundState();
native bool SF2_IsClientEliminated(int client);
native int SF2_GetMaxBossCount();
native int SF2_BossIndexToBossID(int bossIndex);
native int SF2_BossIndexToEntIndex(int bossIndex);
native int SF2_AddBoss(const char[] profile, int flags = 0, bool spawnCompanions = true, bool playSpawnSound = true);
native void SF2_SpawnBoss(int bossIndex, const float position[3]);

#define SF2_ACTIVE 3
#define ORDERS 8       // of one bot in one go
#define UPGRADES 70    // numbers to try: the longest list has fewer that are sold to one class
#define GUNS 16

bool g_bBuy, g_bBattle, g_bSay;
bool g_bNav;
int g_iNav;
bool g_bRounds;
int g_iRounds;
int g_iKills, g_iKilled, g_iCrowd;
int g_iBosses, g_iBuyer, g_iBought, g_iRefused;
float g_flBought, g_flBoughtWorst, g_flOpenWorst, g_flCloseWorst;
ArrayList g_hProfiles;
Profiler g_hClock;

#include "net.inc"

public Plugin myinfo = { name = "Titan test: scenes", author = "Titan", description = "The busiest moments of a server", version = "1.0.0", url = "https://titan.tf" };

public APLRes AskPluginLoad2(Handle self, bool late, char[] error, int length)
{
	MarkNativeAsOptional("SF2_IsRunning");
	MarkNativeAsOptional("SF2_GetRoundState");
	MarkNativeAsOptional("SF2_IsClientEliminated");
	MarkNativeAsOptional("SF2_GetMaxBossCount");
	MarkNativeAsOptional("SF2_BossIndexToBossID");
	MarkNativeAsOptional("SF2_BossIndexToEntIndex");
	MarkNativeAsOptional("SF2_AddBoss");
	MarkNativeAsOptional("SF2_SpawnBoss");
	return APLRes_Success;
}

public void OnPluginStart()
{
	g_hProfiles = new ArrayList(ByteCountToCells(64));
	g_hClock = new Profiler();
	Net_OnPluginStart();
	RegServerCmd("pcs_mission", Command_Mission);
	RegServerCmd("pcs_wave", Command_Wave);
	RegServerCmd("pcs_buy", Command_Buy);
	RegServerCmd("pcs_battle", Command_Battle);
	RegServerCmd("pcs_kills", Command_Kills);
	RegServerCmd("pcs_bosses", Command_Bosses);
	RegServerCmd("pcs_nav", Command_Nav);
	RegServerCmd("pcs_rounds", Command_Rounds);
	RegServerCmd("pcs_on", Command_On);
	HookEvent("teamplay_round_start", OnRoundStart, EventHookMode_PostNoCopy);
	SetCommandFlags("tf_mvm_jump_to_wave", GetCommandFlags("tf_mvm_jump_to_wave") & ~FCVAR_CHEAT);
	CreateTimer(0.2, Timer_Buy, _, TIMER_REPEAT);
	CreateTimer(1.0, Timer_Second, _, TIMER_REPEAT);
}

public void SF2_OnBossProfileLoaded(const char[] profile, KeyValues kv)
{
	if (g_hProfiles.FindString(profile) == -1)
	{
		g_hProfiles.PushString(profile);
	}
}

int Number()
{
	return GetCmdArgInt(1);
}

Action Command_Mission(int args)
{
	char name[96];
	GetCmdArg(1, name, sizeof(name));
	ServerCommand("tf_mvm_popfile %s", name);
	return Plugin_Handled;
}

Action Command_Wave(int args)
{
	char text[8];
	GetCmdArg(1, text, sizeof(text));
	int waves = Resource("m_nMannVsMachineMaxWaveCount");
	int wave = StrEqual(text, "last") ? waves : StringToInt(text);
	PrintToServer("PCS wave %d of %d", wave, waves);
	if (wave > waves)
	{
		return Plugin_Handled;
	}
	ServerCommand("tf_mvm_jump_to_wave %d", wave);
	ServerCommand("pc_wave");
	return Plugin_Handled;
}

Action Command_Buy(int args)
{
	g_bBuy = Number() != 0;
	g_iBought = g_iRefused = 0;
	g_flBought = g_flBoughtWorst = g_flOpenWorst = g_flCloseWorst = 0.0;
	return Plugin_Handled;
}

Action Command_Battle(int args)
{
	g_bBattle = Number() != 0;
	ConVar fire = FindConVar("tf_bot_fire_weapon_at_all_times");
	if (fire != null)
	{
		fire.BoolValue = g_bBattle;
	}
	if (g_bBattle)
	{
		TFClassType busy[] = { TFClass_Soldier, TFClass_DemoMan, TFClass_Pyro, TFClass_Heavy };
		for (int client = 1, n; client <= MaxClients; client++)
		{
			if (IsClientInGame(client) && GetClientTeam(client) >= 2)
			{
				SetEntProp(client, Prop_Send, "m_iDesiredPlayerClass", busy[n++ / 2 % sizeof(busy)]);
				ForcePlayerSuicide(client);
			}
		}
	}
	return Plugin_Handled;
}

Action Command_Bosses(int args)
{
	g_iBosses = Number();
	return Plugin_Handled;
}

Action Command_Nav(int args)
{
	g_bNav = Number() != 0;
	g_iNav = 0;
	return Plugin_Handled;
}

Action Command_Kills(int args)
{
	g_iKills = Number();
	g_iCrowd = args > 1 ? GetCmdArgInt(2) : 0;
	g_iKilled = 0;
	ConVar fire = FindConVar("tf_bot_fire_weapon_at_all_times");
	if (fire != null)
	{
		fire.BoolValue = g_iKills > 0;
	}
	return Plugin_Handled;
}

/** Bots on RED hardly hit a robot, so a wave with them has none of the deaths and new robots of a real one. */
void Kills()
{
	int red[MAXPLAYERS + 1], robots[MAXPLAYERS + 1], reds, blus;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || !IsPlayerAlive(client))
		{
			continue;
		}
		if (GetClientTeam(client) == 2)
		{
			red[reds++] = client;
			SetEntityHealth(client, 5000);
		}
		else if (!TF2_IsPlayerInCondition(client, TFCond_UberchargedHidden) && !TF2_IsPlayerInCondition(client, TFCond_Ubercharged))
		{
			robots[blus++] = client; // out of the robots' spawn room
		}
	}
	for (int i = 0; i < g_iKills && reds > 0 && blus > g_iCrowd; i++)
	{
		int at = GetRandomInt(0, blus - 1), by = red[GetRandomInt(0, reds - 1)];
		SDKHooks_TakeDamage(robots[at], by, by, 100000.0, DMG_BULLET, GetEntPropEnt(by, Prop_Send, "m_hActiveWeapon"));
		g_iKilled += IsPlayerAlive(robots[at]) ? 0 : 1;
		robots[at] = robots[--blus];
	}
	PrintToServer("PCS kills: %d robots, %d alive outside", g_iKilled, blus);
}

Action Command_Rounds(int args)
{
	g_bRounds = Number() != 0;
	g_iRounds = 0;
	FindConVar("mp_bonusroundtime").IntValue = g_bRounds ? 5 : 15;
	return Plugin_Handled;
}

void OnRoundStart(Event event, const char[] name, bool dontBroadcast)
{
	if (g_bRounds)
	{
		PrintToServer("PCS round start");
	}
}

/** A team wins; TF2 makes the map again for the next round. */
void WinRound(int team)
{
	int win = CreateEntityByName("game_round_win");
	if (win == -1)
	{
		return;
	}
	DispatchKeyValue(win, "force_map_reset", "1");
	DispatchSpawn(win);
	SetVariantInt(team);
	AcceptEntityInput(win, "SetTeam");
	PrintToServer("PCS round won by %d", team);
	AcceptEntityInput(win, "RoundWin");
	RemoveEntity(win);
}

Action Command_On(int args)
{
	g_bSay = Number() != 0;
	return Plugin_Handled;
}

int Resource(const char[] what)
{
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	return resource == -1 ? 0 : GetEntProp(resource, Prop_Send, what);
}

// ---- purchases

void Send(int client, const char[] section)
{
	KeyValues kv = new KeyValues(section);
	FakeClientCommandKeyValues(client, kv);
	delete kv;
}

float Stop()
{
	g_hClock.Stop();
	return g_hClock.Time * 1000.0;
}

Action Timer_Buy(Handle timer)
{
	if (!g_bBuy)
	{
		return Plugin_Continue;
	}
	for (int i = 0; i < MaxClients; i++)
	{
		g_iBuyer = g_iBuyer % MaxClients + 1;
		if (IsClientInGame(g_iBuyer) && GetClientTeam(g_iBuyer) == 2 && IsPlayerAlive(g_iBuyer))
		{
			Buy(g_iBuyer);
			break;
		}
	}
	return Plugin_Continue;
}

void Buy(int client)
{
	static const int slots[] = { -1, 0, 1, 2 }; // the player, then the weapons
	SetEntProp(client, Prop_Send, "m_nCurrency", 30000);
	SetEntProp(client, Prop_Send, "m_bInUpgradeZone", 1);
	g_hClock.Start();
	Send(client, "MvM_UpgradesBegin");
	float ms = Stop();
	g_flOpenWorst = ms > g_flOpenWorst ? ms : g_flOpenWorst;
	for (int i = 0; i < ORDERS; i++)
	{
		int slot = slots[GetRandomInt(0, sizeof(slots) - 1)], upgrade = GetRandomInt(0, UPGRADES - 1);
		int before = GetEntProp(client, Prop_Send, "m_nCurrency");
		KeyValues kv = new KeyValues("MVM_Upgrade");
		kv.JumpToKey("upgrade", true);
		kv.SetNum("itemslot", slot);
		kv.SetNum("upgrade", upgrade);
		kv.SetNum("count", 1);
		kv.Rewind();
		g_hClock.Start();
		FakeClientCommandKeyValues(client, kv);
		ms = Stop();
		delete kv;
		if (GetEntProp(client, Prop_Send, "m_nCurrency") < before)
		{
			g_iBought++;
			g_flBought += ms;
			g_flBoughtWorst = ms > g_flBoughtWorst ? ms : g_flBoughtWorst;
		}
		else
		{
			g_iRefused++;
		}
		if (ms >= 10.0)
		{
			PrintToServer("PCS slow order: %.1f ms, class %d, slot %d, upgrade %d, %d bought before", ms, GetEntProp(client, Prop_Send, "m_iClass"), slot, upgrade, g_iBought);
		}
	}
	g_hClock.Start();
	Send(client, "MvM_UpgradesDone");
	ms = Stop();
	g_flCloseWorst = ms > g_flCloseWorst ? ms : g_flCloseWorst;
	SetEntProp(client, Prop_Send, "m_bInUpgradeZone", 0);
}

void SayBought()
{
	PrintToServer("PCS orders: %d bought, mean %.2f ms, worst %.2f ms; %d refused; the menu opened in %.2f ms and closed in %.2f ms at worst",
		g_iBought, g_flBought / float(g_iBought > 0 ? g_iBought : 1), g_flBoughtWorst, g_iRefused, g_flOpenWorst, g_flCloseWorst);
}

// ---- a full fight

void Fight()
{
	int guns, entity = -1;
	while ((entity = FindEntityByClassname(entity, "obj_sentrygun")) != -1)
	{
		guns++;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || !IsPlayerAlive(client) || GetClientTeam(client) < 2)
		{
			continue;
		}
		TF2_IgnitePlayer(client, client);
		TF2_MakeBleed(client, client, 2.0);
		if (guns < GUNS && GetEntityFlags(client) & FL_ONGROUND && GetRandomInt(0, 3) == 0)
		{
			guns++;
			Gun(client);
		}
	}
}

void Gun(int client)
{
	int gun = CreateEntityByName("obj_sentrygun");
	if (gun == -1)
	{
		return;
	}
	float where[3];
	GetClientAbsOrigin(client, where);
	DispatchKeyValueVector(gun, "origin", where);
	DispatchKeyValueInt(gun, "TeamNum", GetClientTeam(client));
	DispatchKeyValue(gun, "defaultupgrade", "2");
	DispatchKeyValue(gun, "spawnflags", "10"); // cannot be destroyed, does not run dry
	DispatchSpawn(gun);
}

// ---- bosses

void Bosses()
{
	int have, walking, waiting = -1;
	for (int i = 0, max = SF2_GetMaxBossCount(); i < max; i++)
	{
		if (SF2_BossIndexToBossID(i) == -1)
		{
			continue;
		}
		have++;
		if (SF2_BossIndexToEntIndex(i) > MaxClients)
		{
			walking++;
		}
		else
		{
			waiting = i;
		}
	}
	PrintToServer("PCS bosses: %d in the round, %d on the map", have, walking);
	if (have < g_iBosses && g_hProfiles.Length > 0)
	{
		char profile[64];
		g_hProfiles.GetString(GetRandomInt(0, g_hProfiles.Length - 1), profile, sizeof(profile));
		PrintToServer("PCS adds the boss %s: %d", profile, SF2_AddBoss(profile, 0, false));
		return;
	}
	if (waiting == -1 || walking >= g_iBosses)
	{
		return;
	}
	int near = -1, seen;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsPlayerAlive(client) && !SF2_IsClientEliminated(client) && GetRandomInt(0, seen++) == 0)
		{
			near = client;
		}
	}
	if (near != -1)
	{
		float where[3];
		GetClientAbsOrigin(near, where);
		where[0] += 150.0;
		SF2_SpawnBoss(waiting, where);
	}
}

public void OnGameFrame()
{
	if (g_iBosses > 0 && SF2_IsRunning()) // the round goes on: nobody is caught out of it
	{
		for (int client = 1; client <= MaxClients; client++)
		{
			if (IsClientInGame(client) && IsPlayerAlive(client) && !SF2_IsClientEliminated(client))
			{
				SetEntityHealth(client, 20000000);
			}
		}
	}
}

// ---- once a second

Action Timer_Second(Handle timer)
{
	if (g_bBuy)
	{
		SayBought();
	}
	if (g_bBattle)
	{
		Fight();
	}
	if (g_iKills > 0)
	{
		Kills();
	}
	if (g_bNav && g_iNav++ % 9 == 0) // TF2 waits two seconds after this event of its own
	{
		Event event = CreateEvent("teamplay_point_unlocked", true);
		if (event != null)
		{
			event.Fire(true);
			PrintToServer("PCS nav");
		}
	}
	if (g_bRounds && g_iRounds++ % 12 == 2)
	{
		WinRound(g_iRounds / 12 % 2 == 0 ? 2 : 3);
	}
	if (g_iBosses > 0 && SF2_IsRunning() && SF2_GetRoundState() == SF2_ACTIVE)
	{
		Bosses();
	}
	if (!g_bSay)
	{
		return Plugin_Continue;
	}
	int all, shots, buildings;
	char name[64];
	for (int entity = MaxClients + 1, max = GetMaxEntities(); entity < max; entity++)
	{
		if (!IsValidEdict(entity))
		{
			continue;
		}
		all++;
		GetEntityClassname(entity, name, sizeof(name));
		shots += strncmp(name, "tf_projectile", 13) == 0 ? 1 : 0;
		buildings += strncmp(name, "obj_", 4) == 0 ? 1 : 0;
	}
	PrintToServer("PCS map: wave=%d entities=%d shots=%d buildings=%d", Resource("m_nMannVsMachineWaveCount"), all, shots, buildings);
	return Plugin_Continue;
}
