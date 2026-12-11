// titan-dodgeball: shared state (cached `dodgeball` section) and helpers.

#define DB_MIN_PLAYERS 4
#define DB_MAX_SR      5000
#define DB_MAX_MPH     3000
#define DB_TAG         "\x07B5B5B5titan.tf | \x01"
#define DB_GREEN       "\x0732CD32"
#define DB_BLUE        "\x0799CCFF"
#define DB_WHITE       "\x01"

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

int Db_HumanCount()
{
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Db_IsHuman(i))
		{
			count++;
		}
	}
	return count;
}

/** Team-coloured player name (legacy FormatName). */
void Db_Name(int client, char[] out, int maxlen)
{
	if (client <= 0 || client > MaxClients || !IsClientInGame(client))
	{
		strcopy(out, maxlen, "Unknown");
		return;
	}
	Format(out, maxlen, "%s%N%s", GetClientTeam(client) == view_as<int>(TFTeam_Blue) ? DB_BLUE : "\x07FF4040", client, DB_WHITE);
}

void Db_PrintToChat(int client, const char[] format, any ...)
{
	char buffer[254];
	SetGlobalTransTarget(client);
	VFormat(buffer, sizeof(buffer), format, 3);
	PrintToChat(client, "%s%s", DB_TAG, buffer);
}

/** Legacy Elo (dodgeball/event.sp), same as the contract's dodgeballElo: the display estimate. */
int Db_EloDiff(int killerSr, int victimSr)
{
	float probability = 1.0 / (Pow(10.0, float(victimSr - killerSr) / 400.0) + 1.0);
	return RoundFloat(16.0 * (1.0 - probability));
}
