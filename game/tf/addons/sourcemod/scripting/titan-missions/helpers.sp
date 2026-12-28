// titan-missions: who helped in the contract that runs now and dropped out
// (#3340). Help is kept by client index, so it was gone after a crash or a kick.
// It waits here by Steam account until the player is back. It only counts for the
// same run: a run key is never used twice. The team rule at the end stays.
// In a race help is for one team (#4607): it stays with that team when the player
// changes sides, and counts again when they are back on it.

/** No team, spectator, RED and BLU. */
#define HELPERS_TEAMS 4

/** Steam account id -> key of the run this player helped in. */
static StringMap s_hHelpedRun;
/** Steam account id -> the teams this player helped in that run, a bit each (a race only). */
static StringMap s_hHelpedTeams;
/** A race: the teams each player helped and is not on now. */
static bool s_bHelpedFor[MAXPLAYERS + 1][HELPERS_TEAMS];

/** The key of the contract that runs now (only one does at a time). False when none runs. */
static bool Helpers_RunKey(char[] out, int maxlen)
{
	if (SideQuest_IsActive())
	{
		strcopy(out, maxlen, g_sSqRunKey);
		return true;
	}
	if (Mission_IsActive())
	{
		strcopy(out, maxlen, g_sMissionKey);
		return true;
	}
	return false;
}

/** The map key of `client`. False for a bot and for who has no Steam id yet. */
static bool Helpers_Account(int client, char[] out, int maxlen)
{
	int account = IsFakeClient(client) ? 0 : GetSteamAccountID(client);
	IntToString(account, out, maxlen);
	return account != 0;
}

void Helpers_OnMapStart()
{
	delete s_hHelpedRun;
	delete s_hHelpedTeams;
	s_hHelpedRun = new StringMap();
	s_hHelpedTeams = new StringMap();
}

static bool Helpers_InRace()
{
	return SideQuest_IsActive() && g_bSqRace;
}

/** The marks of `client` for the teams they left: a new contract starts, or they are gone. */
void Helpers_Clear(int client)
{
	for (int team = 0; team < HELPERS_TEAMS; team++)
	{
		s_bHelpedFor[client][team] = false;
	}
}

/** The player's team changes in a race: the help stays with the team it was for. */
public void Helpers_OnPlayerTeam(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	int from = event.GetInt("oldteam");
	int to = event.GetInt("team");
	if (client == 0 || event.GetBool("disconnect") || !Helpers_InRace() || from == to || from < 0 || to < 0 || from >= HELPERS_TEAMS || to >= HELPERS_TEAMS)
	{
		return;
	}
	s_bHelpedFor[client][from] = g_bSqContributor[client];
	g_bSqContributor[client] = s_bHelpedFor[client][to];
}

/** The teams `client` helped in this race, a bit each. */
static int Helpers_Teams(int client)
{
	int current = IsClientInGame(client) ? GetClientTeam(client) : 0;
	int mask = 0;
	for (int team = 0; team < HELPERS_TEAMS; team++)
	{
		if (team == current ? g_bSqContributor[client] : s_bHelpedFor[client][team])
		{
			mask |= 1 << team;
		}
	}
	return mask;
}

/** `client` leaves: call this before the marks are cleared. */
void Helpers_Keep(int client)
{
	char account[16];
	char run[MISSION_KEY_LEN];
	int teams = Helpers_InRace() ? Helpers_Teams(client) : 0;
	bool helped = teams != 0 || (SideQuest_IsActive() ? g_bSqContributor[client] : g_bHelped[client]);
	if (!helped || s_hHelpedRun == null || !Helpers_RunKey(run, sizeof(run)) || !Helpers_Account(client, account, sizeof(account)))
	{
		return;
	}
	s_hHelpedRun.SetString(account, run);
	s_hHelpedTeams.SetValue(account, teams);
}

/** `client` is in: who helped in this same run before still counts as a helper. */
void Helpers_Restore(int client)
{
	char account[16];
	char helped[MISSION_KEY_LEN];
	char run[MISSION_KEY_LEN];
	if (s_hHelpedRun == null || !Helpers_Account(client, account, sizeof(account)) || !s_hHelpedRun.GetString(account, helped, sizeof(helped)))
	{
		return;
	}
	s_hHelpedRun.Remove(account);
	if (!Helpers_RunKey(run, sizeof(run)) || !StrEqual(run, helped))
	{
		return;
	}
	if (Helpers_InRace())
	{
		// They have no team yet: the mark comes back when they join the side they helped.
		int teams = 0;
		s_hHelpedTeams.GetValue(account, teams);
		for (int team = 0; team < HELPERS_TEAMS; team++)
		{
			s_bHelpedFor[client][team] = (teams & (1 << team)) != 0;
		}
		g_bSqContributor[client] = IsClientInGame(client) && s_bHelpedFor[client][GetClientTeam(client)];
	}
	else if (SideQuest_IsActive())
	{
		g_bSqContributor[client] = true;
	}
	else
	{
		g_bHelped[client] = true;
	}
	LogMessage("Team contract: a helper came back and still counts (run %s)", run);
}
