// titan-seasonal: Halloween bosses (legacy titan/boss/*). On cp_orange maps a
// MONOCULUS or Merasmus spawns every 30–60 min with ≥ 5 players (up to three,
// more often in Halloween; at most 8 bosses alive), with health scaled by
// players (and x10 / x100 / x1000 mods). Damage to a boss is capped at 150
// per hit and progresses law `boss_damage`. When TF2 reports a boss killed
// (`halloween_boss_killed`), every loaded human is a participant of
// `seasonal.boss.defeated`: the server grants the boss XP (legacy 300 XP)
// through the reward kernel; law `defeat_boss` + `defeat_<boss>`.
// `sm_spawnboss` (root) / `sm_deleteboss` (admin).

#define MONOCULUS_BASEHEALTH 8000
#define MONOCULUS_HEALTH_PER_PLAYER 200
#define MERASMUS_BASEHEALTH 33750
#define MERASMUS_HEALTH_PER_PLAYER 2500
#define MAX_BOSS_DAMAGE 150.0
#define MINPLAYERS_BOSS 5

// headless_hatman stays disabled (server crash in CBaseAnimating::GetAttachment, legacy note).
static const char g_sBosses[][] = { "eyeball_boss", "merasmus" };

float g_flBossPos[3][3];

void Boss_Init()
{
	HookEvent("halloween_boss_killed", Event_BossKilled);
	RegAdminCmd("sm_spawnboss", Command_SpawnBoss, ADMFLAG_ROOT, "Spawn a random boss where you stand");
	RegAdminCmd("sm_deleteboss", Command_DeleteBosses, ADMFLAG_GENERIC, "Remove every boss on the map");
}

void Boss_OnMapStart()
{
	if (Seasonal_MapContains("cp_orange_"))
	{
		CreateTimer(GetRandomFloat(1800.0, 3600.0), Timer_SpawnBoss, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
	CreateTimer(GetRandomFloat(30.0, 40.0), Timer_SaveBossPositions, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_SaveBossPositions(Handle timer)
{
	for (int i = 0; i < 3; i++)
	{
		Seasonal_SavePosition(g_flBossPos[i], false);
	}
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

void Boss_Spawn(const float pos[3], const char[] type)
{
	int entity = CreateEntityByName(type);
	if (entity <= MaxClients)
	{
		return;
	}
	TeleportEntity(entity, pos, NULL_VECTOR, NULL_VECTOR);
	DispatchSpawn(entity);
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
		PrintToChatAll("\x01Beware! \x078650ACMONOCULUS!\x01 is lurking about...");
		Seasonal_HudAll(134, 80, 172, "Beware! MONOCULUS is lurking about...");
	}
	else
	{
		PrintToChatAll("\x07ADFF2FMERASMUS!\x01 has appeared!");
		Seasonal_HudAll(173, 255, 47, "MERASMUS has appeared!");
	}
}

public Action Hook_BossDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	if (damage > MAX_BOSS_DAMAGE)
	{
		damage = MAX_BOSS_DAMAGE;
		return Plugin_Changed;
	}
	Seasonal_Law(attacker, LAW_BOSS_DAMAGE, RoundFloat(damage));
	if (inflictor != attacker)
	{
		Seasonal_Law(inflictor, LAW_BOSS_DAMAGE, RoundFloat(damage));
	}
	return Plugin_Continue;
}

public Action Timer_SpawnBoss(Handle timer)
{
	if (!Seasonal_MapContains("cp_orange_") || Boss_PlayerCount() < MINPLAYERS_BOSS || Boss_Count() > 8)
	{
		return Plugin_Continue;
	}
	bool halloween = Holiday_Active(Holiday_Halloween);
	if (halloween || GetRandomInt(1, 2) == 1)
	{
		Boss_Spawn(g_flBossPos[0], g_sBosses[GetRandomInt(0, sizeof(g_sBosses) - 1)]);
	}
	if ((!halloween && GetRandomInt(1, 10) == 1) || (halloween && GetRandomInt(1, 5) == 1))
	{
		Boss_Spawn(g_flBossPos[1], g_sBosses[GetRandomInt(0, sizeof(g_sBosses) - 1)]);
	}
	if ((!halloween && GetRandomInt(1, 20) == 1) || (halloween && GetRandomInt(1, 10) == 1))
	{
		Boss_Spawn(g_flBossPos[2], g_sBosses[GetRandomInt(0, sizeof(g_sBosses) - 1)]);
	}
	return Plugin_Continue;
}

public Action Command_SpawnBoss(int client, int args)
{
	if (client > 0)
	{
		GetClientAbsOrigin(client, g_flBossPos[0]);
		Boss_Spawn(g_flBossPos[0], g_sBosses[GetRandomInt(0, sizeof(g_sBosses) - 1)]);
	}
	return Plugin_Handled;
}

public Action Command_DeleteBosses(int client, int args)
{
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

public void Event_BossKilled(Event event, const char[] name, bool dontBroadcast)
{
	int boss = event.GetInt("boss");
	static const char kinds[][] = { "other", "hhh", "monoculus", "merasmus" };
	static const char laws[][] = { "", LAW_DEFEAT_HHH, LAW_DEFEAT_MONOCULUS, LAW_DEFEAT_MERASMUS };
	int kind = (boss >= 1 && boss <= 3) ? boss : 0;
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

/** Tell every rewarded participant what the boss was worth (legacy XP notice). */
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
			Seasonal_Reply(client, "Boss Defeated: +%d XP", xp);
		}
	}
	delete rewarded;
}
