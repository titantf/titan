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
	Overtime_Load();

	JSONObject filter = view_as<JSONObject>(TitanAPI_GetServerJSON("community.week.filter"));
	if (filter != null)
	{
		if (!Law_CompileFilter(filter, g_CommunityFilter))
		{
			Law_ReportUnread("community challenge", g_sCommunityWeek, g_sCommunityName);
		}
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
	Overtime_OnPlayerUpdated(client);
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
	return g_iCommunityContribution[client] + Community_Pending(client);
}

/** The player's points of this week the site has not answered yet. */
int Community_Pending(int client)
{
	return TitanAPI_GetPendingCounter(client, g_sCommunityKey);
}

/** The Campaign page's one line: "Community goal 1,200/5,000" (#1269), in Overtime "✔ Community Overtime 23/275". */
void Community_FormatLine(char[] out, int maxlen)
{
	if (!Community_Active())
	{
		strcopy(out, maxlen, "Community goal: none now");
		return;
	}
	char total[16], goal[16];
	if (g_bOvertime)
	{
		Objective_Number(Overtime_Total(), total, sizeof(total));
		Objective_Number(Overtime_Target(), goal, sizeof(goal));
		Format(out, maxlen, "✔ Community Overtime %s/%s", total, goal);
		return;
	}
	Objective_Number(Community_Total(), total, sizeof(total));
	Objective_Number(g_iCommunityGoal, goal, sizeof(goal));
	Format(out, maxlen, "%sCommunity goal %s/%s", Community_Total() >= g_iCommunityGoal ? "✔ " : "", total, goal);
}

/** The community goal's page text: its name, the totals, your part and time left. */
void Community_FormatAbout(int client, char[] out, int maxlen)
{
	if (!Community_Active())
	{
		strcopy(out, maxlen, "No community goal is running.\nEveryone on Titan fills the\nnext one together.");
		return;
	}
	char name[192], total[16], goal[16], mine[16], left[32], extra[160];
	Titan_WrapText(g_sCommunityName, name, sizeof(name), TITAN_MENU_WIDTH);
	Objective_TimeToString(g_iCommunityExpires - TitanAPI_Now(), left, sizeof(left));
	if (g_bOvertime)
	{
		Overtime_FormatAbout(client, name, left, out, maxlen);
		return;
	}
	Objective_Number(Community_Total(), total, sizeof(total));
	Objective_Number(g_iCommunityGoal, goal, sizeof(goal));
	Objective_Number(Community_Contribution(client), mine, sizeof(mine));
	FormatEx(extra, sizeof(extra), "\nEveryone: %s/%s\nYou: +%s\nEnds in %s", total, goal, mine, left);
	strcopy(out, maxlen, name);
	StrCat(out, maxlen, extra);
}

/**
 * Law progress toward the community challenge; returns true when points
 * counted. The hint stays empty while it waits (Progress_HintDue).
 */
bool Community_OnLaw(int client, const char[] code, int amount, int client2, int extra, char[] hint, int hintLen)
{
	if (!g_bCommunityLocal || !Community_Active() || !StrEqual(code, g_sCommunityModule))
	{
		return false;
	}
	if (!Law_TaskMatches(g_CommunityFilter, "community challenge", g_sCommunityName, code, client, amount, client2, extra, g_sGamemode))
	{
		return false;
	}
	if (!Objective_Gate(g_CommunityState[client], amount, g_fRoundStart))
	{
		return false;
	}
	TitanAPI_AddCounter(client, g_sCommunityKey, amount);
	g_iCommunityAdded += amount;
	int reached = g_bOvertime ? Overtime_Total() : Community_Total();
	int target = g_bOvertime ? Overtime_Target() : g_iCommunityGoal;
	if (!Progress_HintDue(client, "#community", reached - amount, reached, target))
	{
		return true;
	}
	char points[16], total[16], goal[16];
	Objective_Number(amount, points, sizeof(points));
	Objective_Number(reached, total, sizeof(total));
	Objective_Number(target, goal, sizeof(goal));
	Titan_ContractLine(hint, hintLen, g_bOvertime ? "Community Overtime" : "Community goal", g_sCommunityName, points, total, goal);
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

/** The player left: the next one in this slot starts from nothing. */
void Community_Forget(int client)
{
	Objective_ClearState(g_CommunityState[client]);
	g_iCommunityContribution[client] = 0;
}
