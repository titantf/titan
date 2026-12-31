// Who is in the round here (include/titan/law/round.inc has the rule per game
// mode, #1747). Law_Fire asks Round_EventSide before it sends an event, and
// Law_GetSide gives the answer to the plugins that match the rules.
//
// Players who were in the round are remembered by userid until the next round
// starts: one who is caught in Slender Fortress and waits on BLU keeps "play a
// round" and the top damage of that round.

static LawRoundKind g_RoundKind;

/** The userid that played the running round in this slot, 0 when none did. */
static int g_iRoundUser[MAXPLAYERS + 1];

/** The event being sent: whose it is and the side they count on. */
static int g_iEventClient;
static LawSide g_EventSide;
/** The victim of the infection being sent: a zombie already, but they count as the human they were (#5206). */
static int g_iTurned;

/** Slender Fortress log: codes already told this round, counted and ignored apart. */
static StringMap g_hRoundTold;

void Round_Init()
{
	g_hRoundTold = new StringMap();
	Round_RefreshKind();
	CreateTimer(1.0, Round_Tick, _, TIMER_REPEAT);
}

void Round_OnMapStart()
{
	Round_RefreshKind();
	Round_Reset();
}

/** A round starts: nobody has played it yet. */
void Round_Reset()
{
	for (int client = 0; client <= MaxClients; client++)
	{
		g_iRoundUser[client] = 0;
	}
	g_hRoundTold.Clear();
}

static void Round_RefreshKind()
{
	bool modes = GetFeatureStatus(FeatureType_Native, "TitanMode_HasSet") == FeatureStatus_Available;
	bool slender = QL_IsSlender() || TitanSlender_IsRunning() || (modes && TitanMode_Is("slender-fortress"));
	g_RoundKind = Law_KindFor(slender, modes && TitanMode_HasSet("redround"), QL_SingleTeam(), Titan_HumansOnBlu());
}

/** The mode is known a moment after the map starts, so it is read again every second. */
public Action Round_Tick(Handle timer)
{
	Round_RefreshKind();
	// In Slender Fortress everybody is on RED between two rounds.
	if (g_RoundKind == LawRound_Slender && TitanSlender_IsRunning() && !TitanSlender_RoundRuns(TitanSlender_Round()))
	{
		return Plugin_Continue;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (QL_IsHuman(client) && Round_Side(client) == LawSide_Round)
		{
			g_iRoundUser[client] = GetClientUserId(client);
		}
	}
	return Plugin_Continue;
}

/** Where `client` stands in the round right now; `dying`: at their own death (TitanSlender_InRound). */
LawSide Round_Side(int client, bool dying = false)
{
	if (client <= 0 || client > MaxClients || !IsClientInGame(client))
	{
		return LawSide_Out;
	}
	int team = GetClientTeam(client);
	if (g_RoundKind != LawRound_Slender || team < 2)
	{
		return Law_SideFor(g_RoundKind, team);
	}
	return Law_SideFor(g_RoundKind, team, TitanSlender_InRound(client, dying),
		TitanSlender_IsRunning() && SF2_IsClientProxy(client));
}

/** The side `client` counts on for `code`; LawSide_Out = the event is not sent. */
LawSide Round_EventSide(int client, const char[] code)
{
	bool was = g_iRoundUser[client] != 0 && g_iRoundUser[client] == GetClientUserId(client);
	LawSide side = Law_EventSide(g_RoundKind, Round_Side(client), code, was);
	if (g_RoundKind == LawRound_Slender && Law_IsRoundCode(code))
	{
		Round_Tell(client, code, side);
	}
	return side;
}

/** One line per code and answer each round, so the server log shows the rule at work. No name, no Steam ID. */
static void Round_Tell(int client, const char[] code, LawSide side)
{
	char key[72];
	Format(key, sizeof(key), "%d:%s", side, code);
	if (!g_hRoundTold.SetValue(key, true, false))
	{
		return;
	}
	switch (side)
	{
		case LawSide_Out: LogMessage("Slender round rule: %s by a player who is not in the round (team %d) ignored.", code, GetClientTeam(client));
		case LawSide_Other: LogMessage("Slender round rule: %s by a proxy counts only for a rule on BLU.", code);
		default: LogMessage("Slender round rule: %s by a player in the round (team %d) counted.", code, GetClientTeam(client));
	}
}

/**
 * Law_Fire sends an event of `client`. An event can set off another one (a
 * contract that completes), so the one before comes back in Round_EndEvent.
 */
void Round_BeginEvent(int client, LawSide side, int &lastClient, LawSide &lastSide)
{
	lastClient = g_iEventClient;
	lastSide = g_EventSide;
	g_iEventClient = client;
	g_EventSide = side;
}

void Round_EndEvent(int lastClient, LawSide lastSide)
{
	g_iEventClient = lastClient;
	g_EventSide = lastSide;
}

/** native LawSide Law_GetSide(int client); */
public any Native_GetSide(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	return client > 0 && client == g_iEventClient ? g_EventSide : Round_Side(client);
}

/** The events of an infection of `client` follow; 0 ends them. */
void Round_SetTurned(int client)
{
	g_iTurned = client;
}

/** native int Law_GetTeam(int client, bool named = false); */
public any Native_GetTeam(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (client <= 0 || client > MaxClients || !IsClientInGame(client))
	{
		return 0;
	}
	int team = GetClientTeam(client);
	bool other = client == g_iTurned;
	if (GetNativeCell(2) && g_bZombiesOnBlu)
	{
		other = !other;
	}
	return other ? Law_OtherTeam(team) : team;
}
