// titan-api: live-test players (TITAN_LIVETEST builds only; release builds never
// include this file). `titan_livetest_player <bot name> <steamid64>` makes the
// fake client of that name count as a human with that SteamID64, so a bot takes
// the real join path: session.start, snapshot, titan-admin's roles wait and ban
// check (docs/game/LIVE-TESTS.md). `titan_livetest_player <bot name>` alone
// forgets it.

static StringMap s_LivetestPlayers;

void Livetest_Init()
{
	s_LivetestPlayers = new StringMap();
	RegServerCmd("titan_livetest_player", Command_LivetestPlayer, "Live tests: treat the bot <name> as the human <steamid64>");
}

static Action Command_LivetestPlayer(int args)
{
	if (args < 1 || args > 2)
	{
		PrintToServer("Usage: titan_livetest_player <bot name> [steamid64]");
		return Plugin_Handled;
	}
	char name[MAX_NAME_LENGTH], steamid[STEAMID_LEN];
	GetCmdArg(1, name, sizeof(name));
	if (args == 1)
	{
		s_LivetestPlayers.Remove(name);
		PrintToServer("%s livetest player \"%s\" removed", PLUGIN_TAG, name);
		return Plugin_Handled;
	}
	GetCmdArg(2, steamid, sizeof(steamid));
	s_LivetestPlayers.SetString(name, steamid);
	PrintToServer("%s livetest player \"%s\" = %s", PLUGIN_TAG, name, steamid);
	return Plugin_Handled;
}

static int s_LivetestUserId[MAXPLAYERS + 1];
static char s_LivetestSteamId[MAXPLAYERS + 1][STEAMID_LEN];

/**
 * The SteamID64 a live test gave this bot. False for humans and other bots.
 * Matched by name once, then kept for the bot's userid (TF2 may rename a bot
 * after it joins).
 */
bool Livetest_PlayerSteamId(int client, char[] steamid, int maxlen)
{
	if (s_LivetestPlayers == null || client <= 0 || client > MaxClients
		|| !IsClientConnected(client) || !IsFakeClient(client))
	{
		return false;
	}
	int userId = GetClientUserId(client);
	if (s_LivetestUserId[client] == userId && s_LivetestSteamId[client][0] != '\0')
	{
		strcopy(steamid, maxlen, s_LivetestSteamId[client]);
		return true;
	}
	char name[MAX_NAME_LENGTH];
	GetClientName(client, name, sizeof(name));
	if (!s_LivetestPlayers.GetString(name, steamid, maxlen))
	{
		return false;
	}
	s_LivetestUserId[client] = userId;
	strcopy(s_LivetestSteamId[client], sizeof(s_LivetestSteamId[]), steamid);
	return true;
}

bool Livetest_IsPlayer(int client)
{
	char steamid[STEAMID_LEN];
	return Livetest_PlayerSteamId(client, steamid, sizeof(steamid));
}
