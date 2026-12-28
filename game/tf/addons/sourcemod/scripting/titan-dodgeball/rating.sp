// titan-dodgeball: skill rating (legacy dodgeball/event.sp
// Dodgeball_PlayerDeath, §16 rows 175–179, and the starting-player count of
// titan/event.sp Event_PlayerSpawn). Only human-on-human kills with at least
// 4 players on RED and BLU at round start count (#3248); the server applies
// Elo, the HUD shows the local estimate right away. No kill counts while a bot plays for one of the
// two (titan-autoplay, #1417), or when no rocket did it: a Nuke or a Thanos Snap (#3899).

int g_iStartingPlayers;
bool g_bAnnounced[MAXPLAYERS + 1];

void Rating_Init()
{
	HookEvent("player_spawn", Event_RatingSpawn);
	HookEvent("player_death", Event_RatingDeath, EventHookMode_Pre);
}

void Rating_ResetClient(int client)
{
	g_bAnnounced[client] = false;
}

public void Event_RatingSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (!Db_IsDodgeball() || !Db_IsHuman(client) || !IsPlayerAlive(client))
	{
		return;
	}
	g_iStartingPlayers = Db_PlayerCount();
	if (!Db_IsRated(g_iStartingPlayers) && !g_bAnnounced[client])
	{
		Db_PrintToChat(client, "Skill rating adjustment is disabled. Need at least 4 players (%d/4)", g_iStartingPlayers);
		g_bAnnounced[client] = true;
		CreateTimer(5.0, Timer_ResetAnnounce, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_ResetAnnounce(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client > 0)
	{
		g_bAnnounced[client] = false;
	}
	return Plugin_Stop;
}

static bool Rating_ByRocket(int inflictor)
{
	char classname[64];
	return inflictor > MaxClients && IsValidEntity(inflictor) && GetEntityClassname(inflictor, classname, sizeof(classname))
		&& Db_IsRocket(classname);
}

public Action Event_RatingDeath(Event event, const char[] name, bool dontBroadcast)
{
	int victim = GetClientOfUserId(event.GetInt("userid"));
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	if (!g_bApi || !Db_IsDodgeball() || !Db_IsHuman(attacker) || !Db_IsHuman(victim) || victim == attacker
		|| !Db_IsRated(g_iStartingPlayers) || !Rating_ByRocket(event.GetInt("inflictor_entindex"))
		|| TitanAutoplay_Is(attacker) || TitanAutoplay_Is(victim))
	{
		return Plugin_Continue;
	}
	char victimId[24];
	if (!TitanAPI_GetSteamId64(victim, victimId, sizeof(victimId)))
	{
		return Plugin_Continue;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("victimSteamId", victimId);
	payload.SetInt("startingPlayers", g_iStartingPlayers);
	bool queued = TitanAPI_Emit(attacker, TITAN_EV_DODGEBALL_KILL, payload, TITAN_EV_DODGEBALL_KILL_FLAGS);
	delete payload;
	if (!queued)
	{
		return Plugin_Continue;
	}
	// Local estimate (the server's result replaces it).
	int attackerBefore = g_iSr[attacker], victimBefore = g_iSr[victim];
	int diff = Db_EloDiff(attackerBefore, victimBefore);
	g_iSr[attacker] += diff * 3;
	if (g_iSr[attacker] > DB_MAX_SR)
	{
		g_iSr[attacker] = DB_MAX_SR;
	}
	g_iSr[victim] -= diff;
	if (g_iSr[victim] < 0)
	{
		g_iSr[victim] = 0;
	}
	if (g_iSr[attacker] > g_iSeasonHigh[attacker])
	{
		g_iSeasonHigh[attacker] = g_iSr[attacker];
	}
	char line[32];
	SetHudTextParams(-1.0, -1.0, 2.0, 255, 255, 255, 255, 0, 0.35, 0.0, 0.1);
	if ((GetClientButtons(attacker) & IN_SCORE) == 0)
	{
		Db_SrLine(line, sizeof(line), attackerBefore, g_iSr[attacker]);
		ShowSyncHudText(attacker, g_hSkillRatingHud, "%s", line);
	}
	if ((GetClientButtons(victim) & IN_SCORE) == 0)
	{
		Db_SrLine(line, sizeof(line), victimBefore, g_iSr[victim]);
		ShowSyncHudText(victim, g_hSkillRatingHud, "%s", line);
	}
	return Plugin_Continue;
}

/** The server's ratings replace the estimate (killer = event actor, victim from the result). */
void Rating_OnResult(const char[] steamId64, TitanEventStatus status, JSONObject result)
{
	if ((status != TitanEvent_Applied && status != TitanEvent_Duplicate) || result == null || !g_bApi)
	{
		return;
	}
	int killer = TitanAPI_FindClientBySteamId64(steamId64);
	if (Db_IsHuman(killer) && result.HasKey("killer"))
	{
		JSONObject k = view_as<JSONObject>(result.Get("killer"));
		g_iSr[killer] = k.GetInt("sr");
		g_iSeasonHigh[killer] = k.GetInt("seasonHigh");
		delete k;
	}
}
