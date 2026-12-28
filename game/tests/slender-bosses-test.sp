// Test plugin of slender-bosses.sh (titantf/titan#2604): puts every loaded Slender Fortress boss next to a bot that
// stands still and cannot die, a few at a time, and logs which of them hit it.
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2_stocks>

public Plugin myinfo = { name = "Slender bosses test" };

native int SF2_GetRoundState();
native bool SF2_IsClientEliminated(int client);
native int SF2_AddBoss(const char[] profile, int flags = 0, bool spawnCompanions = true, bool playSpawnSound = true);
native void SF2_RemoveBoss(int bossIndex);
native int SF2_GetBossType(int bossIndex);
native int SF2_GetBossState(int bossIndex);
native int SF2_BossIndexToEntIndex(int bossIndex);
native int SF2_GetBossMaxAttackIndexes(int bossIndex);
native void SF2_SpawnBoss(int bossIndex, const float position[3]);

#define NO_TELEPORT (1 << 1)
#define CHASER 2
#define STATE_CHASE 3
#define ROUND_ACTIVE 3
#define MAX_BOSSES 64
#define BATCH 6
#define FIRST 10.0
#define AGAIN 24.0
#define RING 170.0
#define HEALTH 20000000 // some bosses do 99999 damage, times three
#define SPEED 3.0 // of the game's clock, while the bosses play

ArrayList g_Names; // of all bosses, then of those that did not hit or slow at first
ArrayList g_Slow; // the bosses whose electric hit has to slow
int g_All, g_Next, g_Pass = 1, g_Bot, g_Alone, g_Rounds, g_Deaths;
int g_Boss[BATCH] = { -1, ... }, g_Attacked[BATCH], g_Hits[BATCH], g_Chased[BATCH], g_Attacks[BATCH], g_Slowed[BATCH];
char g_Name[BATCH][64];
float g_End, g_Spot[3], g_Around[BATCH][3];
bool g_Playing, g_Ready, g_Done;

public void OnPluginStart()
{
	g_Names = new ArrayList(ByteCountToCells(64));
	g_Slow = new ArrayList(ByteCountToCells(64));
	char path[PLATFORM_MAX_PATH], line[64];
	BuildPath(Path_SM, path, sizeof(path), "configs/slender-slow.txt");
	File list = OpenFile(path, "r");
	while (list != null && list.ReadLine(line, sizeof(line)))
	{
		TrimString(line);
		if (line[0] != '\0') g_Slow.PushString(line);
	}
	delete list;
	CreateTimer(0.5, Look, _, TIMER_REPEAT);
}

public void SF2_OnBossProfileLoaded(const char[] profile, KeyValues kv)
{
	if (g_Names.FindString(profile) == -1) g_Names.PushString(profile);
}

public void OnConfigsExecuted()
{
	Set("nb_player_stop", 1.0); // the bots stand still, so none of them ends the round
	// A bot that becomes a Medic dies for it, and is out of the round.
	Set("tf_bot_reevaluate_class_in_spawnroom", 0.0);
	Set("tf_bot_keep_class_after_death", 1.0);
	Set("sv_cheats", 1.0);
	LogMessage("Slender bosses test: ready");
}

void Set(const char[] name, float value)
{
	ConVar cvar = FindConVar(name);
	if (cvar != null) cvar.SetFloat(value);
	else LogMessage("Slender bosses test: no setting %s", name);
}

public void SF2_OnRoundStateChange(int oldState, int newState)
{
	LogMessage("Slender bosses test: round state %d", newState);
}

public void SF2_OnBossAttacked(int boss, int attack)
{
	int i = Slot(boss);
	if (i != -1) g_Attacked[i]++;
}

public void SF2_OnClientDamagedByBoss(int client, int boss, int inflictor, float damage, int damageType)
{
	int i = Slot(boss);
	if (i == -1) return;
	g_Hits[i]++;
	// The slow of its electric or stun hit comes right after this.
	if (client != g_Bot) return;
	TF2_RemoveCondition(client, TFCond_Dazed);
	RequestFrame(Slowed, boss);
}

void Slowed(int boss)
{
	int i = Slot(boss);
	if (i != -1 && IsBot(g_Bot) && TF2_IsPlayerInCondition(g_Bot, TFCond_Dazed)) g_Slowed[i]++;
}

public void OnClientPutInServer(int client)
{
	SDKHook(client, SDKHook_OnTakeDamageAlivePost, Damaged);
}

// Bullets and projectiles are not told by Slender Fortress, and its bullets skip OnTakeDamage.
void Damaged(int client, int attacker, int inflictor, float damage, int type)
{
	if (client != g_Bot || attacker <= MaxClients || damage <= 0.0) return;
	for (int i = 0; i < BATCH; i++) if (g_Boss[i] != -1 && SF2_BossIndexToEntIndex(g_Boss[i]) == attacker) g_Hits[i]++;
}

public void SF2_OnClientCaughtByBoss(int client, int boss)
{
	int i = Slot(boss);
	LogMessage("Slender bosses test: boss %s caught the bot", i == -1 ? "?" : g_Name[i]);
}

int Slot(int boss)
{
	for (int i = 0; i < BATCH; i++) if (g_Boss[i] == boss) return i;
	return -1;
}

public void OnGameFrame()
{
	if (g_Playing && IsBot(g_Bot)) SetEntityHealth(g_Bot, HEALTH);
}

bool IsBot(int client)
{
	return client > 0 && IsClientInGame(client) && IsPlayerAlive(client) && !SF2_IsClientEliminated(client);
}

Action Look(Handle timer)
{
	if (g_Done) return Plugin_Stop;
	if (SF2_GetRoundState() != ROUND_ACTIVE)
	{
		if (g_Playing) Remove(false);
		g_Ready = false;
		return Plugin_Continue;
	}
	if (!g_Ready)
	{
		g_Ready = Prepare();
		return Plugin_Continue;
	}
	if (!IsBot(g_Bot))
	{
		LogMessage("Slender bosses test: the bot is gone");
		if (g_Playing)
		{
			Remove(false);
			// These bosses would take one bot after the other.
			if (++g_Deaths == 2) Skip();
		}
		g_Ready = false;
		return Plugin_Continue;
	}
	if (!g_Playing)
	{
		Add();
		return Plugin_Continue;
	}
	TeleportEntity(g_Bot, g_Spot, NULL_VECTOR, { 0.0, 0.0, 0.0 });
	for (int i = 0; i < BATCH; i++)
	{
		if (g_Boss[i] == -1) continue;
		int state = SF2_GetBossState(g_Boss[i]);
		if (state >= STATE_CHASE) g_Chased[i]++;
		int entity = SF2_BossIndexToEntIndex(g_Boss[i]);
		if (state >= STATE_CHASE || entity <= 0 || !IsValidEntity(entity)) continue;
		// It has to see the bot: a boss is spawned with a random look.
		float from[3], look[3];
		GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", from);
		MakeVectorFromPoints(from, g_Spot, look);
		GetVectorAngles(look, look);
		look[0] = look[2] = 0.0;
		TeleportEntity(entity, NULL_VECTOR, look, NULL_VECTOR);
	}
	if (GetGameTime() >= g_End) Remove(true);
	return Plugin_Continue;
}

// The round's own bosses go, and the bot goes to an open spot.
bool Prepare()
{
	for (int i = 0; i < MAX_BOSSES; i++) SF2_RemoveBoss(i);
	if (g_All == 0) g_All = g_Names.Length;
	int area = -1;
	while ((area = FindEntityByClassname(area, "trigger_capture_area")) != -1) AcceptEntityInput(area, "Disable");
	g_Bot = 0;
	int best = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsBot(client)) continue;
		if (g_Bot == 0) g_Bot = client;
		float at[3];
		GetClientAbsOrigin(client, at);
		Try(at, best);
	}
	if (g_Bot == 0)
	{
		if (++g_Alone < 60) return false;
		g_Alone = 0;
		if (++g_Rounds <= 10)
		{
			LogMessage("Slender bosses test: a new round, as all bots are out");
			ServerCommand("mp_restartgame 1");
			return false;
		}
		LogMessage("Slender bosses test: no bot is left");
		g_Done = true;
		return false;
	}
	g_Alone = 0;
	Set("host_timescale", SPEED);
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "info_player_teamspawn")) != -1)
	{
		float at[3];
		GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", at);
		Try(at, best);
	}
	entity = -1;
	while ((entity = FindEntityByClassname(entity, "item_*")) != -1)
	{
		float at[3];
		GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", at);
		Try(at, best);
	}
	LogMessage("Slender bosses test: %d bosses, the bot stands at %.0f %.0f %.0f with %d open sides", g_All, g_Spot[0], g_Spot[1], g_Spot[2], best);
	SetEntityFlags(g_Bot, GetEntityFlags(g_Bot) & ~FL_DUCKING);
	return best > 0;
}

// Keeps the spot when more bosses fit around it than around the best one so far.
void Try(const float at[3], int &best)
{
	float ground[3], around[BATCH][3];
	if (!Ground(at, ground)) return;
	int open;
	for (int i = 0; i < BATCH; i++)
	{
		float side[3], eye[3], hit[3];
		float turn = DegToRad(360.0 / BATCH * i);
		side = ground;
		side[0] += Cosine(turn) * RING;
		side[1] += Sine(turn) * RING;
		eye = ground;
		eye[2] += 45.0;
		hit = side;
		hit[2] += 45.0;
		TR_TraceHullFilter(eye, hit, { -20.0, -20.0, -20.0 }, { 20.0, 20.0, 30.0 }, MASK_PLAYERSOLID, World);
		if (TR_DidHit() || !Ground(side, side) || FloatAbs(side[2] - ground[2]) > 24.0) continue;
		around[open++] = side;
	}
	if (open <= best) return;
	best = open;
	g_Spot = ground;
	for (int i = 0; i < BATCH; i++) g_Around[i] = around[i % open];
}

bool Ground(const float at[3], float ground[3])
{
	float from[3], to[3];
	from = at;
	from[2] += 40.0;
	to = at;
	to[2] -= 100.0;
	TR_TraceRayFilter(from, to, MASK_PLAYERSOLID, RayType_EndPoint, World);
	if (!TR_DidHit() || TR_StartSolid()) return false;
	TR_GetEndPosition(ground);
	ground[2] += 2.0;
	return true;
}

bool World(int entity, int mask)
{
	return entity == 0;
}

void Add()
{
	if (g_Next >= g_Names.Length)
	{
		LogMessage("Slender bosses test: done");
		g_Done = true;
		return;
	}
	TeleportEntity(g_Bot, g_Spot, NULL_VECTOR, { 0.0, 0.0, 0.0 });
	int size = g_Pass == 1 ? BATCH : BATCH / 2;
	int last = g_Pass == 1 ? g_All : g_Names.Length;
	for (int i = 0; i < BATCH; i++)
	{
		g_Boss[i] = -1;
		if (i >= size || g_Next + i >= last) continue;
		g_Attacked[i] = g_Hits[i] = g_Chased[i] = g_Attacks[i] = g_Slowed[i] = 0;
		g_Names.GetString(g_Next + i, g_Name[i], sizeof(g_Name[]));
		int boss = SF2_AddBoss(g_Name[i], NO_TELEPORT, false, false);
		if (boss < 0)
		{
			LogMessage("Slender bosses test: boss %s does not load", g_Name[i]);
			continue;
		}
		if (SF2_GetBossType(boss) != CHASER)
		{
			LogMessage("Slender bosses test: boss %s does not chase", g_Name[i]);
			SF2_RemoveBoss(boss);
			continue;
		}
		g_Boss[i] = boss;
		g_Attacks[i] = SF2_GetBossMaxAttackIndexes(boss);
		SF2_SpawnBoss(boss, g_Around[i * BATCH / size]);
	}
	g_End = GetGameTime() + (g_Pass == 1 ? FIRST : AGAIN);
	g_Playing = true;
}

// A batch that a round's end broke off is played again.
void Remove(bool count)
{
	int size = g_Pass == 1 ? BATCH : BATCH / 2;
	for (int i = 0; i < BATCH; i++)
	{
		if (g_Boss[i] == -1) continue;
		SF2_RemoveBoss(g_Boss[i]);
		g_Boss[i] = -1;
		if (!count) continue;
		LogMessage("Slender bosses test: boss %s pass %d attacks %d chased %d attacked %d slowed %d hits %d", g_Name[i], g_Pass, g_Attacks[i], g_Chased[i], g_Attacked[i], g_Slowed[i], g_Hits[i]);
		// The electric hit can be one of several attacks, so 10 seconds may pass without it.
		bool noSlow = g_Slowed[i] == 0 && g_Slow.FindString(g_Name[i]) != -1;
		if (g_Pass == 1 && g_Attacks[i] > 0 && (g_Hits[i] == 0 || noSlow)) g_Names.PushString(g_Name[i]);
	}
	g_Playing = false;
	if (count) Next(size);
}

void Skip()
{
	int size = g_Pass == 1 ? BATCH : BATCH / 2;
	int last = g_Pass == 1 ? g_All : g_Names.Length;
	for (int i = 0; i < size && g_Next + i < last; i++) LogMessage("Slender bosses test: skipped %s, the bot died twice", g_Name[i]);
	Next(size);
}

void Next(int size)
{
	g_Deaths = 0;
	g_Next += size;
	if (g_Pass == 1 && g_Next >= g_All)
	{
		g_Next = g_All;
		g_Pass = 2;
	}
}
