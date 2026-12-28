// titan-dodgeball: shared state (cached `dodgeball` section) and helpers.

#define DB_MAX_SR      5000
#define DB_MAX_MPH     3000
#define DB_TAG         TITAN_TAG
#define DB_GREEN       "\x07CF7336"
#define DB_BLUE        "\x074BDEFF"
#define DB_WHITE       "\x07FFFFFF"

bool g_bApi;
Handle g_hSkillRatingHud;

int g_iSr[MAXPLAYERS + 1];
int g_iSeasonHigh[MAXPLAYERS + 1];
int g_iTopSpeed[MAXPLAYERS + 1];
bool g_bLoaded[MAXPLAYERS + 1];

void Db_ResetClient(int client)
{
	g_iSr[client] = 0;
	g_iSeasonHigh[client] = 0;
	g_iTopSpeed[client] = 0;
	g_bLoaded[client] = false;
	Rating_ResetClient(client);
	Top_ResetClient(client);
}

bool Db_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

void Db_Load(int client)
{
	if (!g_bApi || !Db_IsHuman(client))
	{
		return;
	}
	TitanAPI_GetInt(client, "dodgeball.sr", g_iSr[client]);
	TitanAPI_GetInt(client, "dodgeball.seasonHigh", g_iSeasonHigh[client]);
	TitanAPI_GetInt(client, "dodgeball.topSpeed", g_iTopSpeed[client]);
	g_bLoaded[client] = true;
}

/** Legacy g_bIsDodgeball (`sm_servertype` contains "Dodgeball"). */
bool Db_IsDodgeball()
{
	static ConVar cv = null;
	if (cv == null)
	{
		cv = FindConVar("sm_servertype");
	}
	if (cv == null)
	{
		return false;
	}
	char type[64];
	cv.GetString(type, sizeof(type));
	return StrContains(type, "Dodgeball", false) != -1;
}

/** Humans on RED or BLU, dead or alive: the players of this round. */
int Db_PlayerCount()
{
	bool human[MAXPLAYERS + 1];
	int team[MAXPLAYERS + 1];
	for (int i = 1; i <= MaxClients; i++)
	{
		human[i] = Db_IsHuman(i);
		team[i] = human[i] ? GetClientTeam(i) : 0;
	}
	return Db_CountPlayers(human, team, MaxClients + 1);
}

/** Styled player name (titan-chat), ending in white; team-coloured without titan-chat (legacy FormatName). */
void Db_Name(int client, char[] out, int maxlen)
{
	if (client <= 0 || client > MaxClients || !IsClientInGame(client))
	{
		strcopy(out, maxlen, "Unknown");
		return;
	}
	TitanChat_StyledName(client, out, maxlen, GetClientTeam(client) == view_as<int>(TFTeam_Blue) ? "\x0799CCFF" : "\x07FF4040");
}

void Db_PrintToChat(int client, const char[] format, any ...)
{
	char buffer[TITAN_CHAT_FULL_BYTES];
	SetGlobalTransTarget(client);
	VFormat(buffer, sizeof(buffer), format, 3);
	Titan_PrintLine(client, DB_TAG, buffer);
}

/** Legacy Elo (dodgeball/event.sp), same as the contract's dodgeballElo: the display estimate. */
int Db_EloDiff(int killerSr, int victimSr)
{
	float probability = 1.0 / (Pow(10.0, float(victimSr - killerSr) / 400.0) + 1.0);
	return RoundFloat(16.0 * (1.0 - probability));
}
