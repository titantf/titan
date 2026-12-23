/**
 * Plays one MvM mission from its first to its last wave on a throwaway offline server (titantf/titan#708).
 * run.py starts one server per mission: -tmmission <popfile> -tmspeed <n> -tmstuck <game seconds>.
 * Three puppet defenders stand in for players and cannot be hurt. Every robot is watched until it has walked,
 * then it is killed, so a wave ends only when the mission itself has sent every robot that it needs.
 * All times are game seconds. Lines for run.py start with "TM ".
 */
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>

public Plugin myinfo = { name = "titan mission test", author = "titan.tf", description = "Plays one MvM mission on a test server", version = "1.0.0", url = "https://titan.tf" };

#define PUPPETS 3
#define WALKED 350.0 // this far from its first position, a robot has left its spawn
#define HATCH 1000.0 // a bomb carrier dies at this distance from the hatch
#define POINT 500.0 // a robot dies at this distance from a map's only control point
#define CLASS_NORMAL 1 // m_nMannVsMachineWaveClassFlags: this robot has to die before the wave ends

char g_mission[PLATFORM_MAX_PATH], g_map[PLATFORM_MAX_PATH], g_before[PLATFORM_MAX_PATH];
float g_speed = 4.0;
int g_stuck = 240, g_t, g_bot[PUPPETS], g_botId[PUPPETS], g_restarts, g_tour, g_asked;
bool g_running, g_over, g_explored, g_loaded, g_tankRefSeen;
int g_tanks, g_tanksMoved, g_tank[8], g_tankAt[8]; // tanks of this wave, and those alive now
float g_tankFrom[8][3];
int g_wave, g_waves, g_begun, g_last, g_min, g_spawned, g_moved, g_failed, g_passed, g_stuckWaves, g_ended;
float g_from[MAXPLAYERS + 1][3], g_born[MAXPLAYERS + 1];
bool g_seen[MAXPLAYERS + 1], g_walked[MAXPLAYERS + 1];
StringMap g_names; // robot name -> how many came in this wave

void Say(const char[] f, any ...)
{
	char b[1024];
	VFormat(b, sizeof(b), f, 2);
	PrintToServer("TM %s", b);
}

public void OnPluginStart()
{
	GetCommandLineParam("-tmmission", g_mission, sizeof(g_mission));
	g_speed = GetCommandLineParamFloat("-tmspeed", 4.0);
	g_stuck = GetCommandLineParamInt("-tmstuck", 240);
	g_names = new StringMap();
	HookEvent("player_spawn", OnSpawn);
	HookEvent("mvm_begin_wave", OnBegin);
	HookEvent("mvm_wave_complete", OnComplete);
	HookEvent("mvm_wave_failed", OnFailed);
	HookEvent("mvm_mission_complete", OnMission);
	AddCommandListener(OnChangeLevel, "changelevel");
	SetCommandFlags("tf_mvm_jump_to_wave", GetCommandFlags("tf_mvm_jump_to_wave") & ~FCVAR_CHEAT);
}

public void OnMapStart()
{
	GetCurrentMap(g_map, sizeof(g_map));
	Say("MAP %s", g_map);
	CreateTimer(1.0, Tick, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	ServerCommand("sv_hibernate_when_empty 0; tf_allow_server_hibernation 0; mp_timelimit 0");
}

public void OnMapEnd()
{
	if (!g_over) { Say("END the map changed at %d", g_t); Finish("the map changed"); }
}

// Votes, time limits and idle rules may not end the test. A mission that ends itself this way says so.
Action OnChangeLevel(int client, const char[] cmd, int argc)
{
	char to[PLATFORM_MAX_PATH];
	GetCmdArg(1, to, sizeof(to));
	Say("CHANGELEVEL %s blocked at %d", to, g_t);
	return Plugin_Stop;
}

int Resource() { return FindEntityByClassname(-1, "tf_objective_resource"); }
int Res(const char[] prop) { int e = Resource(); return e == -1 ? -1 : GetEntProp(e, Prop_Send, prop); }
bool IsPuppet(int c) { for (int i = 0; i < PUPPETS; i++) if (g_bot[i] == c) return true; return false; }
bool IsRobot(int c) { return IsClientInGame(c) && !IsPuppet(c) && GetClientTeam(c) == 3 && IsPlayerAlive(c); }

void Popfile(char[] s, int n)
{
	s[0] = 0;
	int e = Resource();
	if (e == -1) return;
	char p[PLATFORM_MAX_PATH];
	GetEntPropString(e, Prop_Send, "m_iszMvMPopfileName", p, sizeof(p));
	strcopy(s, n, p[FindCharInString(p, '/', true) + 1]);
	int d = StrContains(s, ".pop", false);
	if (d > 0) s[d] = 0;
}

void RobotName(int c, char[] n, int len)
{
	GetClientName(c, n, len);
	int at;
	while (n[0] == '(' && (at = FindCharInString(n, ')')) != -1) strcopy(n, len, n[at + 1]);
	TrimString(n);
}

// One entry of the wave bar: icon name, robots left and flags. False after the last one.
bool WaveClass(int i, char[] icon, int len, int &count, int &flags)
{
	int e = Resource();
	if (e == -1 || i >= 24) return false;
	char two[2];
	if (i >= 12) two = "2";
	char p[64];
	Format(p, sizeof(p), "m_iszMannVsMachineWaveClassNames%s", two);
	if (!HasEntProp(e, Prop_Send, p)) return false;
	GetEntPropString(e, Prop_Send, p, icon, len, i % 12);
	Format(p, sizeof(p), "m_nMannVsMachineWaveClassCounts%s", two);
	count = GetEntProp(e, Prop_Send, p, _, i % 12);
	Format(p, sizeof(p), "m_nMannVsMachineWaveClassFlags%s", two);
	flags = GetEntProp(e, Prop_Send, p, _, i % 12);
	return true;
}

int Left()
{
	int sum, count, flags;
	char icon[64];
	for (int i = 0; WaveClass(i, icon, sizeof(icon), count, flags); i++) if (flags & CLASS_NORMAL && count > 0) sum += count;
	return sum;
}

// Support robots come back for as long as the wave runs; their deaths do not bring its end closer.
bool IsSupport(int c)
{
	char mine[64], icon[64];
	if (!HasEntProp(c, Prop_Send, "m_iszClassIcon")) return false;
	GetEntPropString(c, Prop_Send, "m_iszClassIcon", mine, sizeof(mine));
	int count, flags;
	bool listed;
	for (int i = 0; WaveClass(i, icon, sizeof(icon), count, flags); i++)
	{
		if (!icon[0] || !StrEqual(icon, mine, false)) continue;
		listed = true;
		if (flags & CLASS_NORMAL && count > 0) return false;
	}
	return listed;
}

void OnSpawn(Event e, const char[] n, bool d)
{
	int c = GetClientOfUserId(e.GetInt("userid"));
	if (!c || IsPuppet(c)) return;
	g_seen[c] = g_walked[c] = false;
	g_born[c] = GetGameTime();
}

void OnBegin(Event e, const char[] n, bool d)
{
	if (g_over || g_running) return;
	g_running = true;
	g_wave = Res("m_nMannVsMachineWaveCount");
	g_waves = Res("m_nMannVsMachineMaxWaveCount");
	g_begun = g_last = g_t;
	g_min = 999999;
	g_spawned = g_moved = g_tanks = g_tanksMoved = 0;
	g_explored = false;
	g_names.Clear();
	Say("BEGIN %d/%d at %d", g_wave, g_waves, g_t);
}

void OnComplete(Event e, const char[] n, bool d)
{
	if (g_over || !g_running) return;
	g_running = false;
	g_passed++;
	Say("WAVE %d OK seconds=%d spawned=%d walked=%d tanks=%d tankswalked=%d explored=%d", g_wave, g_t - g_begun, g_spawned, g_moved, g_tanks, g_tanksMoved, g_explored);
	if (g_wave >= g_waves) g_ended = g_t;
}

void OnFailed(Event e, const char[] n, bool d)
{
	if (g_over || !g_running) return; // also fires when a mission loads
	g_running = false;
	g_failed++;
	Say("WAVE %d LOST seconds=%d spawned=%d walked=%d", g_wave, g_t - g_begun, g_spawned, g_moved);
	if (g_failed > 3) Finish("a wave was lost again and again");
}

void OnMission(Event e, const char[] n, bool d)
{
	if (g_over) return;
	Say("COMPLETE at %d", g_t);
	Finish("");
}

Action NoDamage(int v, int &a, int &i, float &dmg, int &t) { dmg = 0.0; return Plugin_Changed; }

void Finish(const char[] why)
{
	if (g_over) return;
	g_over = true;
	Say("RESULT passed=%d waves=%d stuck=%d lost=%d seconds=%d ents=%d why=%s", g_passed, g_waves, g_stuckWaves, g_failed, g_t, GetEntityCount(), why);
	ServerCommand("quit");
	ServerExecute();
}

void Speed(float f)
{
	FindConVar("sv_cheats").SetInt(1);
	FindConVar("host_timescale").SetFloat(f);
}

// The game kicks a defender that never moves, and without defenders the next wave never starts (#708, run mt1217).
// So idle kicks stay off, and a defender that is gone anyway comes back.
void Puppets()
{
	if (g_t < 3) return;
	ConVar idle = FindConVar("mp_idledealmethod");
	if (idle != null && idle.IntValue != 0) idle.SetInt(0);
	for (int i = 0; i < PUPPETS; i++)
	{
		if (GetClientOfUserId(g_botId[i]) > 0 || (g_t != 3 && g_t % 5 != 0)) continue;
		char n[16];
		Format(n, sizeof(n), "Defender%d", i + 1);
		int c = CreateFakeClient(n);
		g_botId[i] = c > 0 ? GetClientUserId(c) : 0;
		if (g_t > 3) Say("PUPPET %d came back at %d", i + 1, g_t);
	}
	for (int i = 0; i < PUPPETS; i++) g_bot[i] = GetClientOfUserId(g_botId[i]);
	if (g_t < 6) return;
	for (int i = 0; i < PUPPETS; i++)
	{
		int c = g_bot[i];
		if (c < 1 || !IsClientInGame(c)) continue;
		if (GetClientTeam(c) != 2 || TF2_GetPlayerClass(c) != TFClass_Heavy)
		{
			if (GetClientTeam(c) != 2) ChangeClientTeam(c, 2); // the game itself may have put it there, without a class
			TF2_SetPlayerClass(c, TFClass_Heavy);
			SDKUnhook(c, SDKHook_OnTakeDamage, NoDamage);
			SDKHook(c, SDKHook_OnTakeDamage, NoDamage);
		}
		if (!IsPlayerAlive(c)) TF2_RespawnPlayer(c);
	}
}

int Puppet() { for (int i = 0; i < PUPPETS; i++) if (g_bot[i] > 0 && IsClientInGame(g_bot[i]) && IsPlayerAlive(g_bot[i])) return g_bot[i]; return 0; }

void Center(int e, float o[3])
{
	float lo[3], hi[3];
	GetEntPropVector(e, Prop_Data, "m_vecAbsOrigin", o);
	GetEntPropVector(e, Prop_Send, "m_vecMins", lo);
	GetEntPropVector(e, Prop_Send, "m_vecMaxs", hi);
	for (int i = 0; i < 3; i++) o[i] += (lo[i] + hi[i]) / 2.0;
}

// Some maps send robots only after defenders reach a place (a door, a capture area): walk through them all.
void Explore()
{
	ArrayList all = new ArrayList();
	char kinds[][] = { "trigger_multiple", "trigger_once", "trigger_capture_area" };
	for (int k = 0; k < sizeof(kinds); k++)
	{
		int e = -1;
		while ((e = FindEntityByClassname(e, kinds[k])) != -1) if (!GetEntProp(e, Prop_Data, "m_bDisabled")) all.Push(e);
	}
	for (int i = 0; i < PUPPETS && all.Length; i++)
	{
		int e = all.Get(g_tour++ % all.Length);
		float o[3], lo[3], hi[3];
		Center(e, o);
		GetEntPropVector(e, Prop_Send, "m_vecMins", lo);
		GetEntPropVector(e, Prop_Send, "m_vecMaxs", hi);
		o[2] += (lo[2] - hi[2]) / 2.0 + 5.0;
		if (g_bot[i] > 0 && IsClientInGame(g_bot[i]) && IsPlayerAlive(g_bot[i])) TeleportEntity(g_bot[i], o, NULL_VECTOR, NULL_VECTOR);
	}
	g_explored = true;
	delete all;
}

void Kill(int c, int by)
{
	TF2_RemoveCondition(c, TFCond_Ubercharged);
	TF2_RemoveCondition(c, TFCond_UberchargedHidden);
	if (by) SDKHooks_TakeDamage(c, by, by, 60000.0, DMG_BULLET);
	if (IsClientInGame(c) && IsPlayerAlive(c)) ForcePlayerSuicide(c);
}

// The defenders do not stop the bomb, so this does: without it, fast support robots win the wave.
bool AtHatch(int c, const float at[3])
{
	int flag = GetEntPropEnt(c, Prop_Send, "m_hItem"), e = -1;
	if (flag == -1) return false;
	while ((e = FindEntityByClassname(e, "func_capturezone")) != -1)
	{
		float o[3];
		Center(e, o);
		if (GetVectorDistance(at, o) > HATCH) continue;
		Kill(c, 0);
		if (IsValidEntity(flag)) AcceptEntityInput(flag, "ForceReset");
		return true;
	}
	return false;
}

// On a map with one control point its capture wins the round for the robots, and nobody defends it (#708: pitfight).
int OnlyPoint(float at[3])
{
	int e = FindEntityByClassname(-1, "team_control_point");
	if (e == -1 || FindEntityByClassname(e, "team_control_point") != -1) return -1;
	GetEntPropVector(e, Prop_Data, "m_vecAbsOrigin", at);
	return e;
}

// This map pauses the robots until the defenders have built their walls and hit a button (#708: sanctum fortress fpstd).
void StartWave()
{
	int e = -1;
	char n[64];
	while ((e = FindEntityByClassname(e, "logic_relay")) != -1)
	{
		GetEntPropString(e, Prop_Data, "m_iName", n, sizeof(n));
		if (StrEqual(n, "startinglogicwave")) AcceptEntityInput(e, "Trigger"); // does nothing once the wave runs
	}
}

// A tank is destroyed once it has driven a little way, or after 30 seconds.
void Tanks(int by)
{
	int e = -1;
	while ((e = FindEntityByClassname(e, "tank_boss")) != -1)
	{
		float at[3];
		GetEntPropVector(e, Prop_Data, "m_vecAbsOrigin", at);
		g_last = g_t;
		// A tank that the game keeps server-side only comes back as a reference already (#708: rustvalley, watermine).
		int ref = e < 0 ? e : EntIndexToEntRef(e), slot = -1, free = 0;
		if (e < 0 && !g_tankRefSeen) { g_tankRefSeen = true; Say("NOTE a tank_boss is server-only, index %d", EntRefToEntIndex(e)); }
		for (int i = 0; i < sizeof(g_tank); i++)
		{
			if (g_tank[i] == ref) slot = i;
			if (EntRefToEntIndex(g_tank[i]) <= 0) free = i;
		}
		if (slot == -1)
		{
			g_tank[free] = ref;
			g_tankAt[free] = g_t;
			g_tankFrom[free] = at;
			g_tanks++;
			continue;
		}
		bool moved = GetVectorDistance(at, g_tankFrom[slot]) > 150.0;
		if (!moved && g_t < g_tankAt[slot] + 30) continue;
		if (moved && g_tankAt[slot] > 0) { g_tanksMoved++; g_tankAt[slot] = -1000; }
		if (by && e >= 0) SDKHooks_TakeDamage(e, by, by, 99999.0, DMG_BULLET);
		else if (by) { SetVariantInt(GetEntProp(e, Prop_Data, "m_iHealth") + 1); AcceptEntityInput(e, "RemoveHealth"); }
	}
}

void Robots()
{
	int by = Puppet(), idle = g_t - g_last;
	// In a real game support robots live for a while. When the wave does not move on, they are held alive for a
	// minute at a time, so that they do not take every free slot again and again.
	bool hold = idle > 45 && (idle / 45) % 2 == 1;
	float spot[3];
	int point = OnlyPoint(spot);
	for (int c = 1; c <= MaxClients; c++)
	{
		if (!IsClientInGame(c) || !IsRobot(c)) continue;
		float at[3], age = GetGameTime() - g_born[c];
		GetClientAbsOrigin(c, at);
		if (!g_seen[c])
		{
			char n[64];
			int v;
			RobotName(c, n, sizeof(n));
			if (age < 0.5) continue;
			if (!g_names.GetValue(n, v)) g_last = g_t; // a robot that this wave had not sent yet
			g_names.SetValue(n, v + 1);
			g_seen[c] = true;
			g_from[c] = at;
			g_spawned++;
			continue;
		}
		if (!g_walked[c] && GetVectorDistance(at, g_from[c]) > WALKED) { g_walked[c] = true; g_moved++; }
		if (AtHatch(c, at)) continue;
		if (point != -1 && g_walked[c] && GetVectorDistance(at, spot) < POINT) { Kill(c, by); continue; }
		bool support = IsSupport(c);
		if (support && hold) { SetEntityMoveType(c, MOVETYPE_NONE); continue; }
		// This support robot stands for a reactor: the map gives the wave to the robots when it dies (#708: nebulus).
		char called[MAX_NAME_LENGTH];
		if (support && GetClientName(c, called, sizeof(called)) && StrContains(called, "Meltdown") == 0) continue;
		float wait = g_wave == 1 && g_moved < 10 ? 25.0 : 8.0;
		if (support ? age > 20.0 : (g_walked[c] && age > 3.0) || age > wait) Kill(c, by);
	}
	Tanks(by);
	// The destruction robots are walkers of the map itself; each one that gets through costs a life (#708: sanctum_fortress).
	char boss[][] = { "base_boss", "headless_hatman", "eyeball_boss", "merasmus", "tf_zombie", "tf_robot_destruction_robot" };
	for (int k = 0; k < sizeof(boss); k++)
	{
		int e = -1;
		while (by && g_t % 5 == 0 && (e = FindEntityByClassname(e, boss[k])) != -1) SDKHooks_TakeDamage(e, by, by, 99999.0, DMG_BULLET);
	}
}

// What the stuck wave still waits for, for the person who repairs the mission.
void Dump()
{
	char icon[64], n[64];
	int count, flags, v;
	for (int i = 0; WaveClass(i, icon, sizeof(icon), count, flags); i++) if (icon[0]) Say("LEFT icon=%s count=%d flags=%d", icon, count, flags);
	for (int c = 1; c <= MaxClients; c++) if (IsClientInGame(c) && IsRobot(c))
	{
		float at[3];
		GetClientAbsOrigin(c, at);
		Say("ALIVE %N at %.0f %.0f %.0f health=%d", c, at[0], at[1], at[2], GetClientHealth(c));
	}
	StringMapSnapshot s = g_names.Snapshot();
	for (int i = 0; i < s.Length; i++) { s.GetKey(i, n, sizeof(n)); g_names.GetValue(n, v); Say("CAME %d x %s", v, n); }
	delete s;
}

// The game's clock stands still until a player is there. titan-mvm picks a random mission in the first ten
// seconds, so this test asks for its own mission after that. True when the mission is there.
bool Load()
{
	char now[PLATFORM_MAX_PATH];
	Popfile(now, sizeof(now));
	if (!g_asked)
	{
		if (GetGameTime() > 14.0)
		{
			g_asked = g_t;
			strcopy(g_before, sizeof(g_before), now);
			Say("BEFORE %s", now);
			// Emptied, so that the asked mission counts as loaded even when it was the random one and gives
			// itself a display name (#708: mvm_jungleworks_rc1_exp_nullified_processor).
			int e = Resource();
			if (e != -1)
			{
				SetEntPropString(e, Prop_Send, "m_iszMvMPopfileName", "");
			}
			ServerCommand("tf_mvm_popfile \"%s\"", g_mission);
		}
		else if (g_t > 120) Finish("the map did not start");
		return false;
	}
	if (g_t < g_asked + 6) return false;
	// A mission may give itself a display name, so any name since the one emptied above counts as loaded.
	g_waves = Res("m_nMannVsMachineMaxWaveCount");
	bool ok = g_waves > 0 && now[0] != '\0';
	if (!ok && g_t < g_asked + 20) return false;
	Say("MISSION %s now=%s waves=%d ents=%d", ok ? "OK" : "FAIL", now, g_waves, GetEntityCount());
	if (!ok) { Finish("the mission did not load"); return false; }
	Speed(g_speed);
	return true;
}

Action Tick(Handle timer)
{
	g_t++;
	if (g_over) return Plugin_Stop;
	if (g_t == 3) Say("MVM %d ents=%d", GameRules_GetProp("m_bPlayingMannVsMachine"), GetEntityCount());
	Puppets();
	if (!g_loaded) { g_loaded = Load(); return Plugin_Continue; }
	if (!g_running)
	{
		if (g_ended && g_t > g_ended + 60) { Say("COMPLETE after the last wave, without the game's mission event"); Finish(""); return Plugin_Stop; }
		if (g_ended) return Plugin_Continue;
		// An intermission can be a minute long and a wave can wait for "ready": end both early.
		if (GameRules_GetRoundState() != RoundState_RoundRunning && g_t % 10 == 0)
		{
			GameRules_SetPropFloat("m_flRestartRoundTime", GetGameTime() + 1.0);
			if (++g_restarts > 40) Finish("the next wave did not start");
		}
		else if (GameRules_GetRoundState() == RoundState_RoundRunning && ++g_restarts > 300) Finish("no wave was running");
		return Plugin_Continue;
	}
	g_restarts = 0;
	Robots();
	int left = Left();
	if (left < g_min) { g_min = left; g_last = g_t; }
	int idle = g_t - g_last;
	if (idle > 20 && idle % 10 == 0) StartWave();
	if (idle > 90 && idle % 4 == 0) Explore();
	if (g_t % 60 == 0) Say("AT %d wave=%d/%d left=%d spawned=%d walked=%d idle=%d", g_t, g_wave, g_waves, left, g_spawned, g_moved, idle);
	if (idle <= g_stuck) return Plugin_Continue;
	g_running = false;
	g_stuckWaves++;
	Say("WAVE %d STUCK seconds=%d spawned=%d walked=%d left=%d", g_wave, g_t - g_begun, g_spawned, g_moved, left);
	Dump();
	if (g_wave >= g_waves) { Finish("the last wave did not end"); return Plugin_Stop; }
	for (int c = 1; c <= MaxClients; c++) if (IsClientInGame(c) && IsRobot(c)) Kill(c, 0);
	ServerCommand("tf_mvm_jump_to_wave %d", g_wave + 1);
	return Plugin_Continue;
}
