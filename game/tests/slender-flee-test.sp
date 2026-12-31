// Test plugin of slender-maps.sh flee (titantf/titan#6319): seven of TF2's own bots walk on a Slender Fortress map with a
// chasing boss put near them, in turns with titan_slender_bots_flee off and on. It logs where they walk while they see
// the boss, how often it hits them and how late the frames are; slender-flee.py judges it.
//
// sf2bots, which leads the bots on the live servers with a flag at a page or the exit, is not in this repo. Here a flag
// that nobody can take lies where the boss starts, as beside a page with a boss at it. The bosses are two that hurt:
// one that kills by touch leaves no bots to count.
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>
#include <sdkhooks>

public Plugin myinfo = { name = "Slender flee test" };

native int SF2_GetRoundState();
native bool SF2_IsClientEliminated(int client);
native bool SF2_DidClientEscape(int client);
native int SF2_GetMaxBossCount();
native int SF2_AddBoss(const char[] profile, int flags = 0, bool spawnCompanions = true, bool playSpawnSound = true);
native void SF2_RemoveBoss(int bossIndex);
native int SF2_GetBossType(int bossIndex);
native int SF2_GetBossState(int bossIndex);
native int SF2_BossIndexToEntIndex(int bossIndex);
native void SF2_SpawnBoss(int bossIndex, const float position[3]);

#define NO_TELEPORT (1 << 1)
#define CHASER 2
#define STATE_CHASE 3
#define ROUND_ACTIVE 3
#define BOTS 7
#define STRETCHES 16
#define LENGTH 10.0
#define SETTLE 1.0       // of a stretch, before it counts
#define SEES 1000.0      // the same distance as in titan-autoplay
#define HEALTH 20000000  // nobody dies, so both settings have the same bots
#define LATE 0.0225      // a frame takes 0.015 s

static const char g_Names[][] = { "rake", "drtrager" };
static const char g_Classes[][] = { "scout", "soldier", "pyro", "demoman", "heavyweapons", "engineer", "sniper" };

int g_Stretch, g_Boss = -1, g_Flag = INVALID_ENT_REFERENCE, g_Fails, g_NoRoom, g_Few;
bool g_On, g_Done;
float g_Start, g_Begin, g_LastFrame, g_Worst;
int g_Samples, g_Toward, g_Away, g_Still, g_Hits, g_Frames, g_LateFrames, g_Chased;
float g_Speed;
ConVar g_Flee;

public void OnPluginStart()
{
	g_Begin = GetGameTime();
	CreateTimer(0.5, Look, _, TIMER_REPEAT);
}

void Say(const char[] format, any ...)
{
	char line[250];
	VFormat(line, sizeof(line), format, 2);
	LogMessage("Slender maps test: flee: %s", line);
}

void Set(const char[] name, int value)
{
	ConVar cvar = FindConVar(name);
	if (cvar != null) cvar.SetInt(value);
	else Say("no setting %s", name);
}

public void OnConfigsExecuted()
{
	// A bot that changes its class dies for it, and is out of the round.
	Set("tf_bot_reevaluate_class_in_spawnroom", 0);
	Set("tf_bot_keep_class_after_death", 1);
	Set("nb_player_stop", 0);
	GameRules_SetProp("m_nGameType", 1); // capture the flag, or the bots fetch none
}

public void OnClientPutInServer(int client)
{
	SDKHook(client, SDKHook_OnTakeDamageAlivePost, Damaged);
}

void Damaged(int client, int attacker, int inflictor, float damage, int type)
{
	if (g_On && attacker > MaxClients && damage > 0.0) g_Hits++;
}

public void OnGameFrame()
{
	float now = GetEngineTime(), gap = now - g_LastFrame;
	g_LastFrame = now;
	if (!g_On) return;
	for (int client = 1; client <= MaxClients; client++) if (InRound(client)) SetEntityHealth(client, HEALTH);
	if (GetGameTime() - g_Start < SETTLE) return;
	g_Frames++;
	if (gap > LATE) g_LateFrames++;
	if (gap > g_Worst) g_Worst = gap;
}

bool InRound(int client)
{
	return IsClientInGame(client) && IsPlayerAlive(client) && !SF2_IsClientEliminated(client) && !SF2_DidClientEscape(client);
}

Action Look(Handle timer)
{
	if (g_Done) return Plugin_Stop;
	float now = GetGameTime();
	if (now - g_Begin > 420.0)
	{
		Say("too long: stretch %d, round state %d", g_Stretch, SF2_GetRoundState());
		Finish();
		return Plugin_Stop;
	}
	int count, alive;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientConnected(client)) continue;
		count++;
		if (InRound(client)) alive++;
	}
	if (count < BOTS)
	{
		ServerCommand("tf_bot_add 1 %s red normal noquota", g_Classes[count]);
		return Plugin_Continue;
	}
	if (SF2_GetRoundState() != ROUND_ACTIVE || alive < 4)
	{
		if (g_On) Stop(false); // played again in the next round
		if (SF2_GetRoundState() == ROUND_ACTIVE && ++g_Few == 10)
		{
			Say("a new round, as only %d bots are left", alive);
			ServerCommand("mp_restartgame 1");
		}
		return Plugin_Continue;
	}
	g_Few = 0;
	if (!g_On)
	{
		if (!Begin() && ++g_Fails == 60)
		{
			Say("no boss: %s, no room %d of %d times", g_Names[g_Stretch / 2 % sizeof(g_Names)], g_NoRoom, g_Fails);
			Finish();
		}
		return Plugin_Continue;
	}
	Sample();
	if (now - g_Start >= LENGTH)
	{
		Stop(true);
		if (g_Stretch == STRETCHES) Finish();
	}
	return Plugin_Continue;
}

/** The round's own bosses go; one that chases stands 450 units from a bot, or 300. */
bool Begin()
{
	if (g_Flee == null) g_Flee = FindConVar("titan_slender_bots_flee");
	if (g_Flee == null)
	{
		Say("no setting titan_slender_bots_flee");
		Finish();
		return true;
	}
	for (int i = SF2_GetMaxBossCount() - 1; i >= 0; i--) SF2_RemoveBoss(i);
	int bots[MAXPLAYERS + 1], count;
	for (int client = 1; client <= MaxClients; client++) if (InRound(client)) bots[count++] = client;
	float at[3], spot[3];
	GetClientAbsOrigin(bots[GetURandomInt() % count], at);
	if (!Place(at, 450.0, spot) && !Place(at, 300.0, spot))
	{
		g_NoRoom++;
		return false;
	}
	// Both settings get the same boss, one after the other.
	int boss = SF2_AddBoss(g_Names[g_Stretch / 2 % sizeof(g_Names)], NO_TELEPORT, false, false);
	if (boss < 0) return false;
	if (SF2_GetBossType(boss) != CHASER)
	{
		Say("%s does not chase", g_Names[g_Stretch / 2 % sizeof(g_Names)]);
		SF2_RemoveBoss(boss);
		return false;
	}
	SF2_SpawnBoss(boss, spot);
	Lure(spot);
	g_Boss = boss;
	g_Flee.SetInt(g_Stretch % 2);
	g_Samples = g_Toward = g_Away = g_Still = g_Hits = g_Frames = g_LateFrames = g_Chased = 0;
	g_Speed = g_Worst = 0.0;
	g_Start = GetGameTime();
	g_Fails = g_NoRoom = 0;
	g_On = true;
	return true;
}

/** The flag of the other team, which TF2's bots fetch. */
void Lure(const float spot[3])
{
	int flag = EntRefToEntIndex(g_Flag);
	if (flag <= MaxClients)
	{
		flag = CreateEntityByName("item_teamflag");
		if (flag == -1)
		{
			Say("no flag");
			return;
		}
		DispatchKeyValue(flag, "TeamNum", "3");
		DispatchKeyValue(flag, "ReturnTime", "0");
		DispatchKeyValue(flag, "trail_effect", "0");
		DispatchSpawn(flag);
		ActivateEntity(flag);
		SDKHook(flag, SDKHook_StartTouch, NoTouch);
		SDKHook(flag, SDKHook_Touch, NoTouch);
		g_Flag = EntIndexToEntRef(flag);
	}
	TeleportEntity(flag, spot, NULL_VECTOR, NULL_VECTOR);
}

Action NoTouch(int entity, int other)
{
	return Plugin_Handled;
}

bool Place(const float at[3], float far, float spot[3])
{
	float eye[3], end[3];
	eye = at;
	eye[2] += 45.0;
	int first = GetURandomInt() % 8;
	for (int i = 0; i < 8; i++)
	{
		float turn = DegToRad(45.0 * float((first + i) % 8));
		end = eye;
		end[0] += Cosine(turn) * far;
		end[1] += Sine(turn) * far;
		TR_TraceHullFilter(eye, end, { -24.0, -24.0, -20.0 }, { 24.0, 24.0, 38.0 }, MASK_PLAYERSOLID, World);
		if (TR_DidHit()) continue;
		eye = end;
		end[2] -= 145.0;
		TR_TraceRayFilter(eye, end, MASK_PLAYERSOLID, RayType_EndPoint, World);
		bool ground = TR_DidHit() && !TR_StartSolid();
		TR_GetEndPosition(spot);
		spot[2] += 2.0;
		if (ground) return true;
		eye = at;
		eye[2] += 45.0;
	}
	return false;
}

bool World(int entity, int mask)
{
	return entity == 0;
}

/** Every bot that has the boss near and in sight: does it walk to it or away from it? */
void Sample()
{
	int entity = SF2_BossIndexToEntIndex(g_Boss);
	if (entity <= 0 || !IsValidEntity(entity)) return;
	float boss[3], at[3], eye[3], to[3], speed[3], best = 1000000.0, nearest[3];
	GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", boss);
	bool counts = GetGameTime() - g_Start >= SETTLE;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!InRound(client)) continue;
		GetClientAbsOrigin(client, at);
		float dist = GetVectorDistance(at, boss);
		if (dist < best)
		{
			best = dist;
			nearest = at;
		}
		if (!counts || dist > SEES) continue;
		GetClientEyePosition(client, eye);
		to = boss;
		to[2] += 45.0;
		TR_TraceRayFilter(eye, to, MASK_VISIBLE, RayType_EndPoint, World);
		if (TR_DidHit()) continue;
		GetEntPropVector(client, Prop_Data, "m_vecAbsVelocity", speed);
		MakeVectorFromPoints(boss, at, to);
		to[2] = speed[2] = 0.0;
		NormalizeVector(to, to);
		float away = GetVectorDotProduct(speed, to);
		g_Samples++;
		g_Speed += away;
		if (away > 50.0) g_Away++;
		else if (away < -50.0) g_Toward++;
		else if (GetVectorLength(speed) < 50.0) g_Still++;
	}
	if (SF2_GetBossState(g_Boss) >= STATE_CHASE)
	{
		g_Chased++;
		return;
	}
	// It has to see somebody: a boss is spawned with a random look.
	MakeVectorFromPoints(boss, nearest, to);
	GetVectorAngles(to, to);
	to[0] = to[2] = 0.0;
	TeleportEntity(entity, NULL_VECTOR, to, NULL_VECTOR);
}

void Stop(bool count)
{
	g_On = false;
	SF2_RemoveBoss(g_Boss);
	g_Boss = -1;
	if (!count) return;
	Say("stretch %d setting %d boss %s chased %d samples %d toward %d away %d still %d speed %.0f hits %d frames %d late %d worst %.1f",
		g_Stretch, g_Stretch % 2, g_Names[g_Stretch / 2 % sizeof(g_Names)], g_Chased, g_Samples, g_Toward, g_Away, g_Still,
		g_Speed, g_Hits, g_Frames, g_LateFrames, g_Worst * 1000.0);
	g_Stretch++;
}

/** titan-autoplay writes what it did and what that cost when it goes. */
void Finish()
{
	g_Done = true;
	ServerCommand("sm plugins unload titan-autoplay");
	CreateTimer(2.0, Last);
}

Action Last(Handle timer)
{
	Say("done");
	return Plugin_Stop;
}
