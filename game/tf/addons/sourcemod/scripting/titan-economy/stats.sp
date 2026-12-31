// Season board stats (#472, the set brought over from Renown): what the
// season and career boards rank besides XP, reported as hot counters.
//   stat:<key> +1:  headshots, backstabs, critKills, sentryKills (from
//                   Event_ProgressionDeath through Stats_OnKill), buildingsBuilt,
//                   buildingsDestroyed, uberchargesDeployed, revives, captures.
//                   giantsKilled is counted in progression.sp.
//   amount:<key>:   damage and damageTaken (health removed by an enemy, no
//                   overkill, no self damage), healing (player_healed, healer
//                   side) and creditsCollected (MvM, TF2's own count: titan/mvm-cash.inc).
// Humans only, never on Farm servers, and only against the other team, like
// the kill stats. Damage and healing add up in plain arrays and go out once a
// second (and when the player unloads), so a hit costs no native counter call.

#define STATS_MAX_EDICTS 2048
#define STATS_FLUSH 1.0
/** Kept below the 32-bit limit; the server caps the per-minute amount far lower. */
#define STATS_PENDING_MAX 2000000000

// player_death customkill / crit_type (TF2 constants).
#define STATS_CUSTOM_HEADSHOT 1
#define STATS_CUSTOM_BACKSTAB 2
#define STATS_CUSTOM_PENETRATE_HEADSHOT 14 // the Machina, through a player
#define STATS_CUSTOM_HEADSHOT_DECAPITATION 51
#define STATS_CRIT_FULL 2
/** Object type of a spy's sapper (player_builtobject `object`, object_destroyed `objecttype`). */
#define STATS_OBJECT_SAPPER 3
/** teamplay_flag_event `eventtype` of a capture. */
#define STATS_FLAG_CAPTURED 2

enum
{
	StatsAmount_Damage = 0,
	StatsAmount_DamageTaken,
	StatsAmount_Healing,
	StatsAmount_Count
};

static const char s_sAmountKeys[StatsAmount_Count][] = { "damage", "damageTaken", "healing" };

static int s_iPending[MAXPLAYERS + 1][StatsAmount_Count];
/** Victim health when the hit started (OnTakeDamageAlive), read by the post hook. */
static int s_iHealthBefore[MAXPLAYERS + 1];
/** Money TF2 had counted for the player at the last look, -1 before the first. */
static int s_iCreditsSeen[MAXPLAYERS + 1] = { -1, ... };
/** Entity reference of each building already counted: carried and put down again is not a new one. */
static int s_iBuiltRef[STATS_MAX_EDICTS];

void Stats_Init()
{
	HookEvent("player_healed", Event_StatsHealed);
	HookEvent("player_chargedeployed", Event_StatsChargeDeployed);
	HookEvent("revive_player_complete", Event_StatsRevive);
	HookEvent("player_builtobject", Event_StatsBuilt);
	HookEvent("object_destroyed", Event_StatsObjectDestroyed);
	HookEvent("teamplay_point_captured", Event_StatsPointCaptured);
	HookEvent("teamplay_flag_event", Event_StatsFlag);
	CreateTimer(STATS_FLUSH, Timer_StatsFlush, _, TIMER_REPEAT);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			Stats_OnClientPutInServer(client);
		}
	}
}

void Stats_OnMapStart()
{
	for (int i = 0; i < STATS_MAX_EDICTS; i++)
	{
		s_iBuiltRef[i] = 0;
	}
}

/** Every client, bots too: a robot's lost health is the human attacker's damage. */
void Stats_OnClientPutInServer(int client)
{
	Stats_Reset(client);
	SDKHook(client, SDKHook_OnTakeDamageAlive, Hook_StatsTakeDamage);
	SDKHook(client, SDKHook_OnTakeDamageAlivePost, Hook_StatsTakeDamagePost);
}

void Stats_OnDisconnect(int client)
{
	Stats_Flush(client);
	Stats_Reset(client);
}

static void Stats_Reset(int client)
{
	for (int slot = 0; slot < StatsAmount_Count; slot++)
	{
		s_iPending[client][slot] = 0;
	}
	s_iHealthBefore[client] = 0;
	s_iCreditsSeen[client] = -1;
}

/** Send what added up since the last flush (also on TitanAPI_OnPlayerUnloading). */
void Stats_Flush(int client)
{
	for (int slot = 0; slot < StatsAmount_Count; slot++)
	{
		int amount = s_iPending[client][slot];
		if (amount > 0)
		{
			s_iPending[client][slot] = 0;
			Progression_Amount(client, s_sAmountKeys[slot], amount);
		}
	}
	if (Economy_IsHuman(client)) // TF2 counts none outside MvM
	{
		Progression_Amount(client, "creditsCollected", Titan_MvmCashNew(client, s_iCreditsSeen[client]));
	}
}

public Action Timer_StatsFlush(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Stats_Flush(client);
	}
	return Plugin_Continue;
}

/** Not while the server plays for the client (#1417): the sum would go out once they are back. */
static void Stats_Add(int client, int slot, int amount)
{
	if (TitanAutoplay_Is(client))
	{
		return;
	}
	int room = STATS_PENDING_MAX - s_iPending[client][slot];
	s_iPending[client][slot] += amount < room ? amount : room;
}

static bool Stats_Counts()
{
	return g_bApi && !Gamemode_IsFarm();
}

/* ---------------------------------- damage --------------------------------- */

public Action Hook_StatsTakeDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	s_iHealthBefore[victim] = GetClientHealth(victim);
	return Plugin_Continue;
}

/** Health the hit really removed (before minus after, never below 0), so overkill never counts. */
public void Hook_StatsTakeDamagePost(int victim, int attacker, int inflictor, float damage, int damagetype)
{
	int before = s_iHealthBefore[victim];
	s_iHealthBefore[victim] = 0;
	if (!g_bApi || before <= 0 || attacker == victim || attacker < 1 || attacker > MaxClients
		|| !IsClientInGame(attacker) || g_bInSpawn[victim]
		|| Titan_IsForcedRobot(victim) || Titan_IsForcedRobot(attacker) // staff's robots (#1639)
		|| Titan_IsPlayerBoss(attacker) // a "Be the …" item (#1229)
		|| (GetClientTeam(attacker) == GetClientTeam(victim) && !Progression_NeutralFight(victim, attacker)))
	{
		return;
	}
	int after = GetClientHealth(victim);
	int dealt = before - (after > 0 ? after : 0);
	if (after > before) // a Freak Fortress boss lost a life: FF2 filled the health up within the hit (#5940)
	{
		dealt = before;
	}
	if (dealt <= 0)
	{
		return;
	}
	if (!IsFakeClient(attacker))
	{
		Stats_Add(attacker, StatsAmount_Damage, dealt);
		Breakthroughs_OnDamage(attacker, victim, dealt);
	}
	if (!IsFakeClient(victim))
	{
		Stats_Add(victim, StatsAmount_DamageTaken, dealt);
	}
}

/* ---------------------------------- kills ---------------------------------- */

/** A counted kill of an enemy (Event_ProgressionDeath already applied the kill filters). */
void Stats_OnKill(Event event, int attacker)
{
	if (!g_bApi || !Economy_IsHuman(attacker))
	{
		return;
	}
	int custom = event.GetInt("customkill");
	if (custom == STATS_CUSTOM_HEADSHOT || custom == STATS_CUSTOM_PENETRATE_HEADSHOT || custom == STATS_CUSTOM_HEADSHOT_DECAPITATION)
	{
		Progression_Stat(attacker, "headshots");
	}
	else if (custom == STATS_CUSTOM_BACKSTAB)
	{
		Progression_Stat(attacker, "backstabs");
	}
	if (event.GetInt("crit_type") == STATS_CRIT_FULL)
	{
		Progression_Stat(attacker, "critKills");
	}
	if (Stats_IsSentryOf(event.GetInt("inflictor_entindex"), attacker))
	{
		Progression_Stat(attacker, "sentryKills");
	}
}

/** Is `inflictor` a sentry gun built by `builder`, or a rocket of one? */
static bool Stats_IsSentryOf(int inflictor, int builder)
{
	if (inflictor <= MaxClients || !IsValidEntity(inflictor))
	{
		return false;
	}
	char classname[32];
	GetEntityClassname(inflictor, classname, sizeof(classname));
	if (StrEqual(classname, "tf_projectile_sentryrocket"))
	{
		inflictor = GetEntPropEnt(inflictor, Prop_Send, "m_hOwnerEntity");
		if (inflictor <= MaxClients || !IsValidEntity(inflictor))
		{
			return false;
		}
		GetEntityClassname(inflictor, classname, sizeof(classname));
	}
	return StrEqual(classname, "obj_sentrygun") && GetEntPropEnt(inflictor, Prop_Send, "m_hBuilder") == builder;
}

/* ---------------------------------- events --------------------------------- */

public void Event_StatsHealed(Event event, const char[] name, bool dontBroadcast)
{
	int healer = GetClientOfUserId(event.GetInt("healer"));
	int patient = GetClientOfUserId(event.GetInt("patient"));
	int amount = event.GetInt("amount");
	if (!g_bApi || healer == 0 || patient == 0 || healer == patient || amount <= 0 || IsFakeClient(healer))
	{
		return;
	}
	Stats_Add(healer, StatsAmount_Healing, amount);
}

public void Event_StatsChargeDeployed(Event event, const char[] name, bool dontBroadcast)
{
	if (Stats_Counts())
	{
		Progression_Stat(GetClientOfUserId(event.GetInt("userid")), "uberchargesDeployed");
	}
}

/** MvM: `entindex` is the medic who brought the teammate back. */
public void Event_StatsRevive(Event event, const char[] name, bool dontBroadcast)
{
	if (Stats_Counts())
	{
		Progression_Stat(event.GetInt("entindex"), "revives");
	}
}

public void Event_StatsBuilt(Event event, const char[] name, bool dontBroadcast)
{
	int index = event.GetInt("index");
	if (event.GetInt("object") == STATS_OBJECT_SAPPER || index <= MaxClients || index >= STATS_MAX_EDICTS
		|| !IsValidEntity(index))
	{
		return;
	}
	int ref = EntIndexToEntRef(index);
	if (s_iBuiltRef[index] == ref)
	{
		return;
	}
	s_iBuiltRef[index] = ref;
	if (Stats_Counts())
	{
		Progression_Stat(GetClientOfUserId(event.GetInt("userid")), "buildingsBuilt");
	}
}

/** An enemy building (not a sapper) destroyed: the attacker's stat. */
public void Event_StatsObjectDestroyed(Event event, const char[] name, bool dontBroadcast)
{
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	int index = event.GetInt("index");
	if (!Stats_Counts() || !Economy_IsHuman(attacker) || event.GetInt("objecttype") == STATS_OBJECT_SAPPER
		|| index <= MaxClients || !IsValidEntity(index))
	{
		return;
	}
	if (GetEntProp(index, Prop_Send, "m_iTeamNum") == GetClientTeam(attacker)
		|| GetClientOfUserId(event.GetInt("userid")) == attacker)
	{
		return;
	}
	Progression_Stat(attacker, "buildingsDestroyed");
}

/** `cappers` holds one client index per byte. */
public void Event_StatsPointCaptured(Event event, const char[] name, bool dontBroadcast)
{
	// On Jump maps it is the end of a course, sent again after every class change.
	if (!Stats_Counts() || Titan_MapStarts("jump_"))
	{
		return;
	}
	char cappers[MAXPLAYERS + 1];
	event.GetString("cappers", cappers, sizeof(cappers));
	for (int i = 0; cappers[i] != '\0'; i++)
	{
		Progression_Stat(cappers[i], "captures");
	}
}

/** `player` is the client index of the carrier. */
public void Event_StatsFlag(Event event, const char[] name, bool dontBroadcast)
{
	if (event.GetInt("eventtype") == STATS_FLAG_CAPTURED && Stats_Counts())
	{
		Progression_Stat(event.GetInt("player"), "captures");
	}
}
