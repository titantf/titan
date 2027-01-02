// titan-server: `!seed` — ask the community for more players (legacy
// titan/seed.sp). The request is the immediate event `server.seed` of the
// requesting player; the website posts it (Discord seed role) and enforces its
// own cooldown (`rejected COOLDOWN`). The local 120 s cooldown is kept.

#define SEED_LOCAL_COOLDOWN 120.0

float g_flLastSeed = -SEED_LOCAL_COOLDOWN;

void Seed_Init()
{
	RegConsoleCmd("sm_seed", Command_Seed, "Ask for more players to join this server.");
	RegConsoleCmd("sm_seeds", Command_Seed, "Ask for more players to join this server.");
}

public Action Command_Seed(int client, int args)
{
	if (!Server_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (!g_bApi || !TitanAPI_IsOnline())
	{
		Titan_PrintToChat(client, "The seed service is not available at this time.");
		return Plugin_Handled;
	}
	float since = GetEngineTime() - g_flLastSeed;
	if (since < SEED_LOCAL_COOLDOWN)
	{
		Titan_PrintToChat(client, "A request was sent recently. Try again in %.0fs.", SEED_LOCAL_COOLDOWN - since);
		return Plugin_Handled;
	}
	g_flLastSeed = GetEngineTime();
	JSONObject payload = new JSONObject();
	TitanAPI_EmitWithCallback(client, TITAN_EV_SERVER_SEED, payload, TITAN_EV_SERVER_SEED_FLAGS, Seed_OnResult, GetClientUserId(client));
	delete payload;
	return Plugin_Handled;
}

public void Seed_OnResult(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any userId)
{
	int client = GetClientOfUserId(userId);
	if (status == TitanEvent_Applied || status == TitanEvent_Duplicate)
	{
		if (client > 0)
		{
			char name[MAX_NAME_LENGTH * 4];
			TitanChat_StyledName(client, name, sizeof(name));
			Titan_PrintPlainAll("%s requested for more players to join. (!seed)", name);
		}
		return;
	}
	if (client == 0)
	{
		return;
	}
	if (StrEqual(code, "COOLDOWN"))
	{
		Titan_PrintToChat(client, "A seed request was sent recently for this server. Please try again later.");
	}
	else
	{
		g_flLastSeed = -SEED_LOCAL_COOLDOWN;
		Titan_PrintToChat(client, "The seed request could not be sent. Please try again later.");
	}
}
