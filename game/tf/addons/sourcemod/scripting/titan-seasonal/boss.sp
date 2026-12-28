// titan-seasonal: Halloween bosses (legacy titan/boss/*). On cp_orange maps a
// MONOCULUS or Merasmus spawns every 30–60 min with ≥ 5 players (up to three,
// more often in Halloween; at most 8 bosses alive), with health scaled by
// players (and x10 / x100 / x1000 mods). Damage to a boss is capped at 150
// per hit and progresses law `boss_damage`. TF2 sends `halloween_boss_killed` once for every
// attacker; the first one of a boss counts (boss_pure.sp, #1926): every loaded human is a participant
// of `seasonal.boss.defeated`, the server grants the boss XP (legacy 300 XP) through the reward
// kernel, and law `defeat_boss` + `defeat_<boss>` go up. Bosses that die close together give one
// chat line. `sm_spawnboss` (root) / `sm_deleteboss` (admin).
// During a boss fight event (#338, `bossFight` of effects.sp) one more comes
// every BOSS_EVENT_MIN to BOSS_EVENT_MAX seconds, with the same players, cap,
// place checks, law progress and XP.
// Staff can pick the boss of a season on titan.tf (#534, Boss_Pick); `sm_spawnboss` stays random.

#define MONOCULUS_BASEHEALTH 8000
#define MONOCULUS_HEALTH_PER_PLAYER 200
#define MERASMUS_BASEHEALTH 33750
#define MERASMUS_HEALTH_PER_PLAYER 2500
#define MAX_BOSS_DAMAGE 150.0
#define MINPLAYERS_BOSS 5
#define BOSS_HULL_RADIUS 48.0  // room a boss needs on its spot (#1309): wider and taller than a player
#define BOSS_HULL_HEIGHT 160.0
#define BOSS_EVENT_FIRST 60    // seconds after the event or the map starts: the spots are saved by then
#define BOSS_EVENT_MIN 180
#define BOSS_EVENT_MAX 300
#define BOSS_EVENT_RETRY 30    // no players, no room or no checked spot

// headless_hatman stays disabled (server crash in CBaseAnimating::GetAttachment, legacy note).
// The order of BOSS_MONOCULUS and BOSS_MERASMUS (boss_pure.sp).
static const char g_sBosses[][] = { "eyeball_boss", "merasmus" };

float g_flBossPos[3][3];
static int s_iBossEventNext; // GetTime() of the event's next boss, 0 = no event

void Boss_Init()
{
	HookEvent("halloween_boss_killed", Event_BossKilled);
	RegAdminCmd("sm_spawnboss", Command_SpawnBoss, ADMFLAG_CHEATS, "Spawn a random boss where you stand");
	RegAdminCmd("sm_deleteboss", Command_DeleteBosses, ADMFLAG_GENERIC, "Remove every boss on the map");
}

void Boss_OnMapStart()
{
	s_iBossEventNext = 0;
	BossReward_Reset();
	for (int i = 0; i < sizeof(g_flBossPos); i++)
	{
		for (int k = 0; k < 3; k++)
		{
			g_flBossPos[i][k] = 0.0; // no spot of the last map
		}
	}
	if (Seasonal_MapContains("cp_orange_"))
	{
		CreateTimer(GetRandomFloat(1800.0, 3600.0), Timer_SpawnBoss, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
		// Only here: no boss comes on another map (Boss_MaySpawn), and a search costs milliseconds (#2204).
		CreateTimer(GetRandomFloat(30.0, 40.0), Timer_SaveBossPositions, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_SaveBossPositions(Handle timer)
{
	Seasonal_SaveSpots(g_flBossPos, sizeof(g_flBossPos), BOSS_HULL_RADIUS, BOSS_HULL_HEIGHT);
	return Plugin_Continue;
}

int Boss_PlayerCount()
{
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i))
		{
			count++;
		}
	}
	return count;
}

int Boss_Count()
{
	int count = 0;
	for (int i = 0; i < sizeof(g_sBosses); i++)
	{
		int entity = -1;
		while ((entity = FindEntityByClassname(entity, g_sBosses[i])) != -1)
		{
			count++;
		}
	}
	return count;
}

bool Boss_ConVarOn(const char[] name)
{
	ConVar cv = FindConVar(name);
	return cv != null && cv.IntValue == 1;
}

/**
 * A timed boss spawns only on a saved spot that still passes the place checks
 * (#1309: out of spawn rooms and hurt triggers, on the walk from the spawns);
 * else it waits for the next round. `sm_spawnboss` spawns where the admin stands.
 * False when no boss came.
 */
bool Boss_Spawn(const float pos[3], const char[] type, bool check = true)
{
	if (check)
	{
		char reason[64];
		if (pos[0] == 0.0 && pos[1] == 0.0 && pos[2] == 0.0)
		{
			LogMessage("boss %s skipped: no checked spot yet (#1309)", type);
			return false;
		}
		if (!TitanSpots_PointOk(pos, "boss", reason, sizeof(reason)))
		{
			return false; // PointOk logged the refusal
		}
	}
	int entity = CreateEntityByName(type);
	if (entity <= MaxClients)
	{
		return false;
	}
	TeleportEntity(entity, pos, NULL_VECTOR, NULL_VECTOR);
	DispatchSpawn(entity);
	char map[64];
	GetCurrentMap(map, sizeof(map));
	LogMessage("boss %s spawned map=%s at %.0f %.0f %.0f checked=%d walk=%d (#1309)", type, map, pos[0], pos[1], pos[2], check, g_iTitanSpotsWalk);
	bool monoculus = StrEqual(type, "eyeball_boss");
	int players = Boss_PlayerCount();
	int health = monoculus ? MONOCULUS_BASEHEALTH + players * MONOCULUS_HEALTH_PER_PLAYER
		: MERASMUS_BASEHEALTH + players * MERASMUS_HEALTH_PER_PLAYER;
	if (Boss_ConVarOn("tf2x10_enabled"))
	{
		health += RoundFloat(health * 1.2);
	}
	else if (Boss_ConVarOn("tf2x100_enabled"))
	{
		health += RoundFloat(health * 1.4);
	}
	else if (Boss_ConVarOn("tf2x1000_enabled"))
	{
		health += RoundFloat(health * 1.6);
	}
	SetEntProp(entity, Prop_Data, "m_iHealth", health);
	SetEntProp(entity, Prop_Data, "m_iMaxHealth", health);
	SetEntProp(entity, Prop_Data, "m_iTeamNum", monoculus ? 5 : 0);
	SDKHook(entity, SDKHook_OnTakeDamage, Hook_BossDamage);
	if (monoculus)
	{
		PrintToChatAll("\x07FFFFFFBeware! \x078650ACMONOCULUS!\x07FFFFFF is lurking about...");
		Seasonal_HudAll(134, 80, 172, "Beware! MONOCULUS is lurking about...");
	}
	else
	{
		PrintToChatAll("\x07ADFF2FMERASMUS!\x07FFFFFF has appeared!");
		Seasonal_HudAll(173, 255, 47, "MERASMUS has appeared!");
	}
	return true;
}

public Action Hook_BossDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	bool changed = false;
	if (damage > MAX_BOSS_DAMAGE)
	{
		damage = MAX_BOSS_DAMAGE; // a capped hit still counts, for what it takes
		changed = true;
	}
	Seasonal_Law(attacker, LAW_BOSS_DAMAGE, RoundFloat(damage));
	if (inflictor != attacker)
	{
		Seasonal_Law(inflictor, LAW_BOSS_DAMAGE, RoundFloat(damage));
	}
	return changed ? Plugin_Changed : Plugin_Continue;
}

/** An Orange map with enough players and not too many bosses. */
static bool Boss_MaySpawn()
{
	return Seasonal_MapContains("cp_orange_") && Boss_PlayerCount() >= MINPLAYERS_BOSS && Boss_Count() <= 8;
}

/** The boss of the running season, set by staff on titan.tf (#534); a random one while they picked none. */
static int Boss_Pick()
{
	char pick[16];
	if (g_bApi)
	{
		TitanAPI_GetServerString("seasonal.boss", pick, sizeof(pick));
	}
	return Boss_Choice(pick, GetRandomInt(0, sizeof(g_sBosses) - 1));
}

/** Every second from effects.sp: the bosses of a boss fight event (#338). */
void Boss_EventTick(bool on)
{
	int now = GetTime();
	if (!on)
	{
		s_iBossEventNext = 0;
		return;
	}
	if (s_iBossEventNext == 0)
	{
		s_iBossEventNext = now + BOSS_EVENT_FIRST;
		return;
	}
	if (now < s_iBossEventNext)
	{
		return;
	}
	bool came = Boss_MaySpawn() && Boss_Spawn(g_flBossPos[0], g_sBosses[Boss_Pick()]);
	s_iBossEventNext = now + (came ? GetRandomInt(BOSS_EVENT_MIN, BOSS_EVENT_MAX) : BOSS_EVENT_RETRY);
}

public Action Timer_SpawnBoss(Handle timer)
{
	if (!Boss_MaySpawn())
	{
		return Plugin_Continue;
	}
	bool halloween = Holiday_Active(Holiday_Halloween);
	if (halloween || GetRandomInt(1, 2) == 1)
	{
		Boss_Spawn(g_flBossPos[0], g_sBosses[Boss_Pick()]);
	}
	if ((!halloween && GetRandomInt(1, 10) == 1) || (halloween && GetRandomInt(1, 5) == 1))
	{
		Boss_Spawn(g_flBossPos[1], g_sBosses[Boss_Pick()]);
	}
	if ((!halloween && GetRandomInt(1, 20) == 1) || (halloween && GetRandomInt(1, 10) == 1))
	{
		Boss_Spawn(g_flBossPos[2], g_sBosses[Boss_Pick()]);
	}
	return Plugin_Continue;
}

public Action Command_SpawnBoss(int client, int args)
{
	if (client == 0)
	{
		Seasonal_Reply(client, "This command can only be run by players.");
		return Plugin_Handled;
	}
	float pos[3];
	GetClientAbsOrigin(client, pos);
	int boss = GetRandomInt(0, sizeof(g_sBosses) - 1);
	if (!Boss_Spawn(pos, g_sBosses[boss], false))
	{
		Seasonal_Reply(client, "The game could not make a boss right now.");
		return Plugin_Handled;
	}
	LogAction(client, -1, "\"%L\" spawned the boss %s", client, g_sBosses[boss]);
	return Plugin_Handled;
}

public Action Command_DeleteBosses(int client, int args)
{
	LogAction(client, -1, "\"%L\" removed all bosses from the map", client);
	Seasonal_Reply(client, "All bosses on the map have been wiped.");
	for (int i = 0; i < sizeof(g_sBosses); i++)
	{
		int entity = -1;
		while ((entity = FindEntityByClassname(entity, g_sBosses[i])) != -1)
		{
			RemoveEntity(entity);
		}
	}
	return Plugin_Handled;
}

// ---- the reward of a kill (#1926) ----

#define BOSS_KINDS 4
#define BOSS_LINE_SECONDS 5.0  // from the first reward to the chat line: bosses that die in it share the line

// Kinds of `halloween_boss_killed`: 1 HHH, 2 MONOCULUS, 3 Merasmus.
static const char g_sBossClasses[BOSS_KINDS][] = { "", "headless_hatman", "eyeball_boss", "merasmus" };

static int s_iBossPaid[TITAN_ENTITY_SLOTS];     // entity reference of the boss in this slot that was paid
static int s_iBossPaidTick[BOSS_KINDS];         // game tick of the last paid kill of each kind
static int s_iBossLineCount[MAXPLAYERS + 1];    // bosses and XP that wait for the chat line
static int s_iBossLineXp[MAXPLAYERS + 1];
static Handle s_hBossLine;

static void BossReward_Reset()
{
	s_hBossLine = null; // TIMER_FLAG_NO_MAPCHANGE ended it
	for (int i = 0; i < sizeof(s_iBossPaid); i++)
	{
		s_iBossPaid[i] = INVALID_ENT_REFERENCE;
	}
	for (int kind = 0; kind < BOSS_KINDS; kind++)
	{
		s_iBossPaidTick[kind] = -1;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		Boss_OnClientDisconnect(client);
	}
}

void Boss_OnClientDisconnect(int client)
{
	s_iBossLineCount[client] = 0;
	s_iBossLineXp[client] = 0;
}

/**
 * True for the first event of a kill, which it marks as paid. The event does not say which entity
 * died, but TF2 sends it while the boss is still there without health.
 */
static bool BossReward_Take(int kind)
{
	int fresh = -1;
	bool paid = false;
	int entity = -1;
	while (kind > 0 && fresh == -1 && (entity = FindEntityByClassname(entity, g_sBossClasses[kind])) != -1)
	{
		if (!Titan_EntSlot(entity) || GetEntProp(entity, Prop_Data, "m_iHealth") > 0)
		{
			continue;
		}
		if (s_iBossPaid[entity] == EntIndexToEntRef(entity))
		{
			paid = true;
			continue;
		}
		fresh = entity;
	}
	int tick = GetGameTickCount();
	if (!BossReward_IsNew(fresh != -1, paid, tick, s_iBossPaidTick[kind]))
	{
		return false;
	}
	if (fresh != -1)
	{
		s_iBossPaid[fresh] = EntIndexToEntRef(fresh);
	}
	s_iBossPaidTick[kind] = tick;
	return true;
}

public void Event_BossKilled(Event event, const char[] name, bool dontBroadcast)
{
	int boss = event.GetInt("boss");
	static const char kinds[][] = { "other", "hhh", "monoculus", "merasmus" };
	static const char laws[][] = { "", LAW_DEFEAT_HHH, LAW_DEFEAT_MONOCULUS, LAW_DEFEAT_MERASMUS };
	int kind = (boss >= 1 && boss < BOSS_KINDS) ? boss : 0;
	if (!BossReward_Take(kind))
	{
		return; // another attacker of a boss that was paid already
	}
	JSONArray participants = new JSONArray();
	char steamId[24];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Seasonal_IsHuman(client))
		{
			continue;
		}
		Seasonal_Law(client, LAW_DEFEAT_BOSS);
		if (kind > 0)
		{
			Seasonal_Law(client, laws[kind]);
		}
		if (g_bApi && TitanAPI_IsPlayerLoaded(client) && TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
		{
			participants.PushString(steamId);
		}
	}
	LogMessage("boss %s killed: %d players get the reward once (#1926)", kinds[kind], participants.Length);
	if (g_bApi && participants.Length > 0)
	{
		JSONObject payload = new JSONObject();
		payload.SetString("boss", kinds[kind]);
		payload.Set("participants", participants);
		TitanAPI_Emit(0, TITAN_EV_SEASONAL_BOSS_DEFEATED, payload, TITAN_EV_SEASONAL_BOSS_DEFEATED_FLAGS);
		delete payload;
	}
	delete participants;
}

/** Count what the boss was worth to every rewarded participant: the chat line follows (legacy XP notice). */
void Boss_OnResult(TitanEventStatus status, JSONObject result)
{
	if (status != TitanEvent_Applied || result == null || !g_bApi)
	{
		return;
	}
	int xp = result.GetInt("xp");
	JSONArray rewarded = view_as<JSONArray>(result.Get("rewarded"));
	if (rewarded == null)
	{
		return;
	}
	char steamId[24];
	for (int i = 0; i < rewarded.Length; i++)
	{
		rewarded.GetString(i, steamId, sizeof(steamId));
		int client = TitanAPI_FindClientBySteamId64(steamId);
		if (Seasonal_IsHuman(client))
		{
			s_iBossLineCount[client]++;
			s_iBossLineXp[client] += xp;
		}
	}
	delete rewarded;
	if (s_hBossLine == null)
	{
		s_hBossLine = CreateTimer(BOSS_LINE_SECONDS, Timer_BossLine, _, TIMER_FLAG_NO_MAPCHANGE);
	}
}

/** One line for each player, with the total of the bosses that died close together. */
public Action Timer_BossLine(Handle timer)
{
	s_hBossLine = null;
	for (int client = 1; client <= MaxClients; client++)
	{
		int bosses = s_iBossLineCount[client];
		int xp = s_iBossLineXp[client];
		Boss_OnClientDisconnect(client);
		if (bosses < 1 || !Seasonal_IsHuman(client))
		{
			continue;
		}
		if (bosses == 1)
		{
			PrintToChat(client, "\x07FFFFFFBoss Defeated: +%d XP", xp);
		}
		else
		{
			PrintToChat(client, "\x07FFFFFF%d Bosses Defeated: +%d XP", bosses, xp);
		}
	}
	return Plugin_Stop;
}
