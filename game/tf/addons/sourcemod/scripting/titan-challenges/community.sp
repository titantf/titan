// titan-challenges: weekly community challenge (legacy titan/challenge/community.sp).
// The week (name, goal, progress at bootstrap time, law module and filter) is
// the bootstrap `community` server section; the player's contribution is the
// `community` snapshot section. Points are `community:<weekId>` hot counters;
// the 120 s push/pull timers are gone (bootstrap refreshes every 5 min).

char g_sCommunityWeek[32];
char g_sCommunityKey[48];
char g_sCommunityModule[48];
char g_sCommunityName[128];
int g_iCommunityGoal;
int g_iCommunityProgress;      // week progress at the last bootstrap
int g_iCommunityAdded;         // points added on this server since then
int g_iCommunityExpires;
bool g_bCommunityLocal;
LawCompiledFilter g_CommunityFilter;
TitanObjectiveState g_CommunityState[MAXPLAYERS + 1];
int g_iCommunityContribution[MAXPLAYERS + 1];

void Community_Load()
{
	char previous[32];
	strcopy(previous, sizeof(previous), g_sCommunityWeek);
	g_sCommunityWeek[0] = '\0';
	g_bCommunityLocal = false;
	if (!g_bApi)
	{
		return;
	}
	if (!TitanAPI_GetServerString("community.week.id", g_sCommunityWeek, sizeof(g_sCommunityWeek)))
	{
		g_sCommunityWeek[0] = '\0';
		return;
	}
	Format(g_sCommunityKey, sizeof(g_sCommunityKey), "%s:%s", TITAN_COUNTER_COMMUNITY, g_sCommunityWeek);
	TitanAPI_GetServerString("community.week.module", g_sCommunityModule, sizeof(g_sCommunityModule));
	TitanAPI_GetServerString("community.week.name", g_sCommunityName, sizeof(g_sCommunityName));
	TitanAPI_SanitizeRemoteText(g_sCommunityName, sizeof(g_sCommunityName));
	TitanAPI_GetServerInt("community.week.goal", g_iCommunityGoal);
	TitanAPI_GetServerInt("community.week.progress", g_iCommunityProgress);
	TitanAPI_GetServerInt("community.week.expiresAt", g_iCommunityExpires);
	g_iCommunityAdded = 0;

	JSONObject filter = view_as<JSONObject>(TitanAPI_GetServerJSON("community.week.filter"));
	if (filter != null)
	{
		Law_CompileFilter(filter, g_CommunityFilter);
		g_bCommunityLocal = g_sCommunityModule[0] != '\0' && Objective_IsLocal(g_CommunityFilter, g_sGamemode);
		// Stateful counters survive the 5 min bootstrap refresh of the same week.
		for (int client = 1; client <= MaxClients && !StrEqual(previous, g_sCommunityWeek); client++)
		{
			Objective_ReadState(filter, g_CommunityState[client]);
		}
		delete filter;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Community_OnPlayerUpdated(client);
		}
	}
}

void Community_OnPlayerUpdated(int client)
{
	g_iCommunityContribution[client] = 0;
	if (g_bApi)
	{
		TitanAPI_GetInt(client, "community.contribution", g_iCommunityContribution[client]);
	}
}

bool Community_Active()
{
	return g_sCommunityWeek[0] != '\0' && (g_iCommunityExpires == 0 || TitanAPI_Now() < g_iCommunityExpires);
}

/** Week total as seen from this server (bootstrap value + local additions). */
int Community_Total()
{
	return g_iCommunityProgress + g_iCommunityAdded;
}

int Community_Contribution(int client)
{
	return g_iCommunityContribution[client] + TitanAPI_GetPendingCounter(client, g_sCommunityKey);
}

/** Legacy menu/today line: "✔ Name 1,234/5,000 +12\n    (2d 3h)". */
void Community_FormatLine(int client, char[] out, int maxlen)
{
	if (!Community_Active())
	{
		strcopy(out, maxlen, "Community Challenges\n    No community challenge is running.\n \n");
		return;
	}
	char total[16], goal[16], mine[16], left[32];
	Objective_Number(Community_Total(), total, sizeof(total));
	Objective_Number(g_iCommunityGoal, goal, sizeof(goal));
	Objective_Number(Community_Contribution(client), mine, sizeof(mine));
	Objective_TimeToString(g_iCommunityExpires - TitanAPI_Now(), left, sizeof(left));
	Format(out, maxlen, "Community Challenges\n    %s%s %s/%s +%s\n    (%s)\n \n",
		Community_Total() >= g_iCommunityGoal ? "✔ " : "", g_sCommunityName, total, goal, mine, left);
}

/** Law progress toward the community challenge; returns true when points counted. */
bool Community_OnLaw(int client, const char[] code, int amount, int client2, int extra, char[] hint, int hintLen)
{
	if (!g_bCommunityLocal || !Community_Active() || !StrEqual(code, g_sCommunityModule))
	{
		return false;
	}
	if (!Law_CompiledMatches(g_CommunityFilter, client, client2, extra, g_sGamemode))
	{
		return false;
	}
	if (!Objective_Gate(g_CommunityState[client], amount, g_fRoundStart))
	{
		return false;
	}
	TitanAPI_AddCounter(client, g_sCommunityKey, amount);
	g_iCommunityAdded += amount;
	char points[16], total[16], goal[16];
	Objective_Number(amount, points, sizeof(points));
	Objective_Number(Community_Total(), total, sizeof(total));
	Objective_Number(g_iCommunityGoal, goal, sizeof(goal));
	Format(hint, hintLen, "Community Challenge: %s +%s [%s/%s]", g_sCommunityName, points, total, goal);
	return true;
}

void Community_ResetClient(int client, bool spawn)
{
	if (spawn)
	{
		Objective_OnSpawn(g_CommunityState[client]);
	}
	else
	{
		Objective_OnRound(g_CommunityState[client]);
	}
}
