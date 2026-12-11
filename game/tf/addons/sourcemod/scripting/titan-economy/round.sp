// Round logic (legacy titan/round.sp and the round-end part of titan/event.sp):
// round timer, "You earned X XP this round" summary, staff protection between
// rounds, XP boost hint on round start. Counters are flushed at round end by
// titan-api itself (§6 flush triggers).

float g_flRoundStart;

void Round_Init()
{
	HookEvent("teamplay_round_start", Event_RoundStart, EventHookMode_Pre);
	HookEvent("mvm_begin_wave", Event_RoundStart, EventHookMode_Pre);
	HookEvent("teamplay_round_win", Event_RoundEnd);
	HookEvent("mvm_wave_complete", Event_RoundEnd);
	HookEvent("mvm_mission_complete", Event_RoundEnd);
	g_flRoundStart = GetEngineTime();
}

void Round_OnMapStart()
{
	g_flRoundStart = GetEngineTime();
	Progression_OnMapStart();
}

/** Seconds since the round (or MvM wave) started. */
float Round_Seconds()
{
	return GetEngineTime() - g_flRoundStart;
}

/** Legacy staff flags protected between rounds (root, custom1, generic, custom4, custom5). */
static bool Round_IsProtectedStaff(int client)
{
	return CheckCommandAccess(client, "root_admin", ADMFLAG_ROOT, false)
		|| CheckCommandAccess(client, "custom1_admin", ADMFLAG_CUSTOM1, false)
		|| CheckCommandAccess(client, "generic_admin", ADMFLAG_GENERIC, false)
		|| CheckCommandAccess(client, "custom4_admin", ADMFLAG_CUSTOM4, false)
		|| CheckCommandAccess(client, "custom5_admin", ADMFLAG_CUSTOM5, false);
}

public Action Event_RoundStart(Event event, const char[] name, bool dontBroadcast)
{
	g_flRoundStart = GetEngineTime();
	bool mvm = Gamemode_PlayingMvM();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Economy_IsHuman(client))
		{
			continue;
		}
		g_iRoundXpMilli[client] = 0;
		if (!mvm && IsPlayerAlive(client) && Round_IsProtectedStaff(client))
		{
			SetEntProp(client, Prop_Data, "m_takedamage", 2, 1);
		}
		Boosts_ShowHint(client);
	}
	return Plugin_Continue;
}

public void Event_RoundEnd(Event event, const char[] name, bool dontBroadcast)
{
	bool mvm = Gamemode_PlayingMvM();
	char elapsed[32];
	Titan_TimeToDigits(Round_Seconds(), 3, elapsed, sizeof(elapsed));
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Economy_IsHuman(client))
		{
			continue;
		}
		if (g_bRoundNotify[client])
		{
			char xp[24];
			Display_Xp(g_iRoundXpMilli[client], xp, sizeof(xp));
			Titan_PrintToChat(client, "You earned \x0700BFFF%s XP\x01 this %s after %s.", xp, mvm ? "wave" : "round", elapsed);
		}
		g_iRoundXpMilli[client] = 0;
		if (!mvm && IsPlayerAlive(client) && Round_IsProtectedStaff(client))
		{
			SetEntProp(client, Prop_Data, "m_takedamage", 0, 1);
		}
	}
}
