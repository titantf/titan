// titan-mvm: Halloween bosses in MvM waves (#883, ported from Renown's bosses.inc,
// bosses_arrival.inc, bosses_summon.inc and bosses_end.inc, AGPL-3.0). On mvm_ maps (not
// Machine Attacks or the other special maps), every titan_mvm_bosses_every cleared waves
// MONOCULUS!, Merasmus or the Skeleton King joins the next wave a little after it starts, with
// titan_mvm_bosses_seconds to take it down. Never the same boss twice in a row, and never the
// Horseless Headless Horsemann (it crashes servers, see titan-seasonal/boss.sp).
//
// Health is like titan's seasonal bosses: base plus per defender, more at x1000, and one hit
// does at most titan_mvm_bosses_hit_cap, so it stays a fight at x1000. Robots and the boss do
// no damage to each other: it is there for the defenders. It goes away when its time runs
// out, when the wave ends or fails, and when the mission ends. A retried wave brings the boss
// back unless it was defeated; another mission, or this one from the start, has all of them again.
//
// The rules are in boss-pure.sp, the spawn spot and the spawning in boss-spawn.sp.
// titan-mvm.sp calls Boss_Init, Boss_OnMapStart, Boss_OnMapEnd, Boss_OnPluginEnd,
// Boss_OnDisconnect and Boss_OnEntityCreated.

#define BOSS_TICK 0.5
#define BOSS_WARN_SECONDS 30.0 // one "time is running out" line this long before the end

ConVar g_cvBosses;
ConVar g_cvBossesEvery;
ConVar g_cvBossesSeconds;
ConVar g_cvBossesDelay;
ConVar g_cvBossesHealth;
ConVar g_cvBossesHitCap;
ConVar g_cvBossesX1000;

bool g_bBossUp; // a boss of ours is on the map
static int g_iBossRef = INVALID_ENT_REFERENCE;
static int g_iBossType = BOSS_NONE;
static int g_iBossLast = BOSS_NONE;   // the type that came last, not picked next time
static int g_iBossSerial;             // a wave start or end cancels a pending arrival
static int g_iBossWave = -1;          // wave index the boss came in
static int g_iBossDefeatedWave = -1;  // a retried wave does not bring back a defeated boss
static float g_fBossDeadline;
static bool g_bBossWarned;
static int g_iBossHealth;             // last health seen (npc_hurt)
static int g_iBossDamageTotal;
static int g_iBossDamage[MAXPLAYERS + 1];

void Boss_Init()
{
	g_cvBosses = CreateConVar("titan_mvm_bosses", "1", "Halloween bosses (#883): MONOCULUS!, Merasmus or the Skeleton King joins a wave of mvm_ maps now and then, with a time limit (0 off)", _, true, 0.0, true, 1.0);
	g_cvBossesEvery = CreateConVar("titan_mvm_bosses_every", "3", "A boss joins the next wave after this many cleared waves (3: waves 4, 7, 10...)", _, true, 1.0, true, 20.0);
	g_cvBossesSeconds = CreateConVar("titan_mvm_bosses_seconds", "120", "Seconds the defenders get to take a boss down before it gets away", _, true, 30.0, true, 600.0);
	g_cvBossesDelay = CreateConVar("titan_mvm_bosses_delay", "20", "Seconds after the wave starts before the boss comes", _, true, 0.0, true, 120.0);
	g_cvBossesHealth = CreateConVar("titan_mvm_bosses_health", "100", "Percent of the seasonal boss health (base plus per defender)", _, true, 10.0, true, 1000.0);
	g_cvBossesHitCap = CreateConVar("titan_mvm_bosses_hit_cap", "150", "Most damage one hit does to a boss (0 no cap)", _, true, 0.0, true, 10000.0);
	g_cvBossesX1000 = CreateConVar("titan_mvm_bosses_x1000_health", "2.6", "Boss health factor while TF2x1000 is on", _, true, 1.0, true, 50.0);
	HookEvent("mvm_begin_wave", Event_BossWaveBegin);
	HookEvent("mvm_wave_complete", Event_BossWaveEnd, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_failed", Event_BossWaveEnd, EventHookMode_PostNoCopy);
	HookEvent("mvm_mission_complete", Event_BossMissionComplete, EventHookMode_PostNoCopy);
	HookEventEx("mvm_reset_stats", Event_BossReset, EventHookMode_PostNoCopy);
	HookEvent("player_spawn", Event_BossPlayerSpawn);
	HookEventEx("npc_hurt", Event_BossNpcHurt);
	RegAdminCmd("sm_mvmboss", Command_MvmBoss, ADMFLAG_CHEATS, "Bring a Halloween boss into the running wave now: [monoculus|merasmus|skeleton]");
	CreateTimer(BOSS_TICK, Timer_BossTick, _, TIMER_REPEAT);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			Boss_HookPlayer(client);
		}
	}
}

void Boss_OnMapStart()
{
	Boss_Forget();
	g_iBossLast = BOSS_NONE;
	g_iBossDefeatedWave = -1;
	g_iBossSerial++;
	if (Mvm_MapContains("mvm_"))
	{
		Boss_Precache();
	}
}

/** Another mission on this map, or this one from the start: the boss beaten before was not of this run (#2709). */
public void Event_BossReset(Event event, const char[] name, bool dontBroadcast)
{
	if (!CashCarry_Jumping())
	{
		g_iBossDefeatedWave = -1;
	}
}

void Boss_OnMapEnd()
{
	Boss_Forget();
	g_iBossSerial++;
	Boss_RestoreLifetimes();
}

void Boss_OnPluginEnd()
{
	Boss_Despawn(false);
	Boss_RestoreLifetimes();
}

void Boss_OnDisconnect(int client)
{
	if (client >= 1 && client <= MaxClients)
	{
		g_iBossDamage[client] = 0;
	}
}

/** Bosses join waves on this map: titan_mvm_bosses, an MvM mvm_ map, not a special map. */
bool Boss_Active()
{
	return g_cvBosses.BoolValue && Mvm_MapContains("mvm_") && !Mvm_IsSpecial() && Mvm_Playing();
}

/** A wave is being played (not between waves, not on the win or fail screen). */
static bool Boss_WaveRunning()
{
	if (GameRules_GetRoundState() != RoundState_RoundRunning)
	{
		return false;
	}
	int resource = Mvm_ObjectiveResource();
	return resource != -1 && GetEntProp(resource, Prop_Send, "m_bMannVsMachineBetweenWaves") == 0;
}

static void Boss_HookPlayer(int client)
{
	SDKUnhook(client, SDKHook_OnTakeDamage, Boss_OnPlayerDamage);
	SDKHook(client, SDKHook_OnTakeDamage, Boss_OnPlayerDamage);
}

public void Event_BossPlayerSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && IsClientInGame(client))
	{
		Boss_HookPlayer(client);
	}
}

public void Event_BossWaveBegin(Event event, const char[] name, bool dontBroadcast)
{
	g_iBossSerial++;
	Boss_Despawn(false);
	int cleared = event.GetInt("wave_index"); // 0-based: the waves cleared before this one
	if (!Boss_Active() || !Boss_Due(cleared, g_cvBossesEvery.IntValue) || cleared == g_iBossDefeatedWave)
	{
		return;
	}
	g_iBossWave = cleared;
	CreateTimer(g_cvBossesDelay.FloatValue, Timer_BossArrive, g_iBossSerial, TIMER_FLAG_NO_MAPCHANGE);
}

public void Event_BossWaveEnd(Event event, const char[] name, bool dontBroadcast)
{
	g_iBossSerial++;
	Boss_Despawn(true);
}

public void Event_BossMissionComplete(Event event, const char[] name, bool dontBroadcast)
{
	g_iBossSerial++;
	Boss_Despawn(true);
	g_iBossDefeatedWave = -1;
}

public void Event_BossNpcHurt(Event event, const char[] name, bool dontBroadcast)
{
	if (g_bBossUp && event.GetInt("entindex") == EntRefToEntIndex(g_iBossRef))
	{
		g_iBossHealth = event.GetInt("health");
	}
}

public Action Timer_BossArrive(Handle timer, any serial)
{
	if (serial != g_iBossSerial || g_bBossUp || Boss_Raising() || !Boss_Active() || !Boss_WaveRunning())
	{
		return Plugin_Stop;
	}
	if (!Boss_Start(Boss_PickType(g_iBossLast, GetRandomInt(0, 999))))
	{
		LogMessage("No spot or no room for a Halloween boss this wave.");
	}
	return Plugin_Stop;
}

public Action Timer_BossTick(Handle timer)
{
	float now = GetGameTime();
	if (Boss_RaiseTimedOut(now))
	{
		LogMessage("The Skeleton King did not rise; no boss this wave.");
	}
	if (!g_bBossUp)
	{
		return Plugin_Continue;
	}
	int boss = EntRefToEntIndex(g_iBossRef);
	if (boss == INVALID_ENT_REFERENCE)
	{
		Boss_Gone(now < g_fBossDeadline);
		return Plugin_Continue;
	}
	if (now >= g_fBossDeadline)
	{
		Titan_PrintPlainAll("%s%s%s got away.", TITAN_COLOR_GOLD, g_sBossNames[g_iBossType], TITAN_COLOR_DEFAULT);
		Boss_Despawn(true);
		return Plugin_Continue;
	}
	if (!g_bBossWarned && g_fBossDeadline - now <= BOSS_WARN_SECONDS)
	{
		g_bBossWarned = true;
		PrintCenterTextAll("%s leaves in %d seconds!", g_sBossNames[g_iBossType], RoundToCeil(g_fBossDeadline - now));
	}
	return Plugin_Continue;
}

/** The boss is on the map (boss-spawn.sp): health, damage tracking, the clock and the news. */
void Boss_Arrive(int boss, int type, int health)
{
	SetEntProp(boss, Prop_Data, "m_iMaxHealth", health);
	SetEntProp(boss, Prop_Data, "m_iHealth", health);
	SDKUnhook(boss, SDKHook_OnTakeDamage, Boss_OnBossDamage);
	SDKHook(boss, SDKHook_OnTakeDamage, Boss_OnBossDamage);
	int seconds = g_cvBossesSeconds.IntValue;
	g_bBossUp = true;
	g_iBossRef = EntIndexToEntRef(boss);
	g_iBossType = type;
	g_iBossLast = type;
	g_iBossHealth = health;
	g_iBossDamageTotal = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		g_iBossDamage[client] = 0;
	}
	g_bBossWarned = float(seconds) <= BOSS_WARN_SECONDS;
	g_fBossDeadline = GetGameTime() + float(seconds);

	float pos[3];
	GetEntPropVector(boss, Prop_Send, "m_vecOrigin", pos);
	Titan_CreateParticleAt(BOSS_VANISH_PARTICLE, pos, 3.0);
	EmitGameSoundToAll(BOSS_ARRIVE_SOUND, SOUND_FROM_WORLD, SND_NOFLAGS, -1, pos);
	char amount[32];
	Titan_FormatNumber(health, amount, sizeof(amount));
	char clock[16];
	Boss_FormatClock(seconds, clock, sizeof(clock));
	Titan_PrintPlainAll("%s%s%s joins the wave with %s health. Take it down within %s!", TITAN_COLOR_GOLD, g_sBossNames[type], TITAN_COLOR_DEFAULT, amount, clock);
	PrintCenterTextAll("%s joins the wave!", g_sBossNames[type]);
}

/** The boss left the map on its own: killed, or removed by something else. */
static void Boss_Gone(bool beforeDeadline)
{
	int type = g_iBossType;
	bool defeated = Boss_WasDefeated(beforeDeadline, g_iBossHealth, g_iBossDamageTotal);
	Boss_Forget();
	if (!defeated || type == BOSS_NONE)
	{
		return;
	}
	g_iBossDefeatedWave = g_iBossWave;
	int top = 0;
	int most = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_iBossDamage[client] > most && IsClientInGame(client))
		{
			top = client;
			most = g_iBossDamage[client];
		}
	}
	if (top == 0)
	{
		Titan_PrintPlainAll("%s%s%s is down!", TITAN_COLOR_GOLD, g_sBossNames[type], TITAN_COLOR_DEFAULT);
		return;
	}
	char who[256];
	TitanChat_StyledName(top, who, sizeof(who));
	char amount[32];
	Titan_FormatNumber(most, amount, sizeof(amount));
	Titan_PrintNamed(0, "\x01%s%s%s is down! Most damage: %s%s (%s)", TITAN_COLOR_GOLD, g_sBossNames[type], TITAN_COLOR_DEFAULT, who, TITAN_COLOR_DEFAULT, amount);
}

/** Takes our boss off the map, with a puff of smoke when `effect`. */
static void Boss_Despawn(bool effect)
{
	Boss_StopRaising();
	if (!g_bBossUp)
	{
		return;
	}
	int boss = EntRefToEntIndex(g_iBossRef);
	Boss_Forget();
	if (boss == INVALID_ENT_REFERENCE)
	{
		return;
	}
	if (effect)
	{
		float pos[3];
		GetEntPropVector(boss, Prop_Send, "m_vecOrigin", pos);
		Titan_CreateParticleAt(BOSS_VANISH_PARTICLE, pos, 3.0);
		EmitGameSoundToAll(BOSS_VANISH_SOUND, SOUND_FROM_WORLD, SND_NOFLAGS, -1, pos);
	}
	SDKUnhook(boss, SDKHook_OnTakeDamage, Boss_OnBossDamage);
	AcceptEntityInput(boss, "Kill");
}

/** Forgets the boss without touching it (at map change it is gone already). */
static void Boss_Forget()
{
	g_bBossUp = false;
	g_iBossRef = INVALID_ENT_REFERENCE;
	g_iBossType = BOSS_NONE;
	Boss_StopRaising();
}

/** Defenders' hits are capped and counted; robots do the boss no harm. */
public Action Boss_OnBossDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	if (!g_bBossUp || victim != EntRefToEntIndex(g_iBossRef)
		|| attacker < 1 || attacker > MaxClients || !IsClientInGame(attacker))
	{
		return Plugin_Continue;
	}
	if (GetClientTeam(attacker) != view_as<int>(TFTeam_Red))
	{
		damage = 0.0;
		return Plugin_Changed;
	}
	float capped = Boss_CapHit(damage, g_cvBossesHitCap.FloatValue);
	int counted = RoundToCeil(capped);
	g_iBossDamage[attacker] += counted;
	g_iBossDamageTotal += counted;
	if (capped == damage)
	{
		return Plugin_Continue;
	}
	damage = capped;
	return Plugin_Changed;
}

/** The boss and what it fires do no harm to robots. */
public Action Boss_OnPlayerDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	if (!g_bBossUp || GetClientTeam(victim) != view_as<int>(TFTeam_Blue))
	{
		return Plugin_Continue;
	}
	int boss = EntRefToEntIndex(g_iBossRef);
	if (boss == INVALID_ENT_REFERENCE || (!Boss_FromBoss(attacker, boss) && !Boss_FromBoss(inflictor, boss)))
	{
		return Plugin_Continue;
	}
	damage = 0.0;
	return Plugin_Changed;
}

/** `entity` is the boss, or a projectile it owns or threw. */
static bool Boss_FromBoss(int entity, int boss)
{
	if (entity <= MaxClients || !IsValidEntity(entity))
	{
		return false;
	}
	if (entity == boss)
	{
		return true;
	}
	if (HasEntProp(entity, Prop_Send, "m_hOwnerEntity") && GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") == boss)
	{
		return true;
	}
	return HasEntProp(entity, Prop_Send, "m_hThrower") && GetEntPropEnt(entity, Prop_Send, "m_hThrower") == boss;
}

public Action Command_MvmBoss(int client, int args)
{
	if (!Boss_Active() || !Boss_WaveRunning())
	{
		Boss_Reply(client, "A boss can join only a running wave of an mvm_ map, with titan_mvm_bosses 1.");
		return Plugin_Handled;
	}
	if (g_bBossUp || Boss_Raising())
	{
		Boss_Reply(client, "A boss is already in this wave.");
		return Plugin_Handled;
	}
	int type = Boss_PickType(g_iBossLast, GetRandomInt(0, 999));
	if (args >= 1)
	{
		char arg[32];
		GetCmdArg(1, arg, sizeof(arg));
		type = Boss_ParseType(arg);
		if (type == BOSS_NONE)
		{
			Boss_Reply(client, "Usage: sm_mvmboss [monoculus|merasmus|skeleton]");
			return Plugin_Handled;
		}
	}
	g_iBossSerial++;
	g_iBossWave = Mvm_CurrentWave() - 1;
	if (!Boss_Start(type))
	{
		Boss_Reply(client, "No spot or no room for a boss right now.");
		return Plugin_Handled;
	}
	LogAction(client, -1, "\"%L\" brought %s into the wave", client, g_sBossNames[type]);
	return Plugin_Handled;
}

static void Boss_Reply(int client, const char[] message)
{
	if (client > 0 && IsClientInGame(client))
	{
		Titan_PrintToChat(client, "%s", message);
		return;
	}
	ReplyToCommand(client, "%s", message);
}
