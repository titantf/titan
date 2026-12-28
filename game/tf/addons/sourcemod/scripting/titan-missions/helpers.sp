// titan-missions: who helped in the contract that runs now and dropped out
// (#3340). Help is kept by client index, so it was gone after a crash or a kick.
// It waits here by Steam account until the player is back. It only counts for the
// same run: a run key is never used twice. The team rule at the end stays.

/** Steam account id -> key of the run this player helped in. */
static StringMap s_hHelpedRun;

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
	s_hHelpedRun = new StringMap();
}

/** `client` leaves: call this before the marks are cleared. */
void Helpers_Keep(int client)
{
	char account[16];
	char run[MISSION_KEY_LEN];
	bool helped = SideQuest_IsActive() ? g_bSqContributor[client] : g_bHelped[client];
	if (!helped || s_hHelpedRun == null || !Helpers_RunKey(run, sizeof(run)) || !Helpers_Account(client, account, sizeof(account)))
	{
		return;
	}
	s_hHelpedRun.SetString(account, run);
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
	if (SideQuest_IsActive())
	{
		g_bSqContributor[client] = true;
	}
	else
	{
		g_bHelped[client] = true;
	}
	LogMessage("Team contract: a helper came back and still counts (run %s)", run);
}
