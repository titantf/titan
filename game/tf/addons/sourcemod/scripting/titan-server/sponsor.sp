// titan-server: startup sponsor tip (legacy titan/sponsored/*). The bootstrap
// server section `sponsor` names the active startup order of this server
// (matched by the token's GameServer, not by public IP). Every 120 s and on
// join, players of a sponsored server are told who sponsors it.

bool g_bSponsored;
char g_sSponsorName[MAX_NAME_LENGTH];

void Sponsor_OnBootstrap()
{
	int active;
	g_bSponsored = g_bApi && TitanAPI_GetServerInt("sponsor.active", active) && active != 0;
	g_sSponsorName[0] = '\0';
	if (g_bSponsored)
	{
		TitanAPI_GetServerString("sponsor.name", g_sSponsorName, sizeof(g_sSponsorName));
		TitanAPI_SanitizeRemoteText(g_sSponsorName, sizeof(g_sSponsorName));
	}
}

void Sponsor_OnMapStart()
{
	CreateTimer(120.0, Timer_StartupTip, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_StartupTip(Handle timer)
{
	if (g_bSponsored)
	{
		for (int client = 1; client <= MaxClients; client++)
		{
			if (Server_IsHuman(client))
			{
				Sponsor_Tip(client);
			}
		}
	}
	return Plugin_Continue;
}

void Sponsor_OnClientJoined(int client)
{
	if (g_bSponsored)
	{
		Sponsor_Tip(client);
	}
}

static void Sponsor_Tip(int client)
{
	PrintToChat(client, "\x07FFFFFFThis server was sponsored and a startup by \x07FF69B4%s\x07FFFFFF. The sponsor has the right to request gameplay modifications to this server such as maps, bosses, and custom edits to existing features like x10.\n \n", g_sSponsorName);
	PrintToChat(client, "\x07AAAAAA*Gameplay experience may differ from other standard Titan servers hosting the same gamemode.");
}
