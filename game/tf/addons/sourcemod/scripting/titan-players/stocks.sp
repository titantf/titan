// titan-players: small stocks.

#include <titan/common/string>
#include <titan/common/number>
#include <titan/common/format>
#include <titan/common/time>
#include <titan/site>
#include <titan/farmtarget>

enum Season
{
	Season_Lunar = 0,
	Season_Valentines,
	Season_AprilFools,
	Season_RickMay,
	Season_Birthday,
	Season_Halloween,
	Season_Christmas,
	Season_Count
}

/** Display data of the legacy seasonal events (titan/stock/event.sp and the today menus). */
static const char g_sSeasonNames[][] =
{
	"Lunar New Year", "Valentines", "April Fools", "Remembering Rick May", "Founder's Birthday", "Halloween", "Christmas"
};
// Lunar New Year has other days each year: lunar_pure.sp.
static const char g_sSeasonDates[][] =
{
	"", "10 - 24 Feb", "1 - 8 Apr", "8 Apr - 31 May", "1 - 31 Aug", "1 Oct - 7 Nov", "25 Nov - 5 Jan"
};

stock void Season_Name(Season season, char[] out, int maxlen)
{
	strcopy(out, maxlen, g_sSeasonNames[view_as<int>(season)]);
}

stock void Season_Dates(Season season, char[] out, int maxlen)
{
	if (season == Season_Lunar)
	{
		int month, day;
		Time_MonthDay(month, day);
		Lunar_Dates(Time_Year(), month, day, out, maxlen);
		return;
	}
	strcopy(out, maxlen, g_sSeasonDates[view_as<int>(season)]);
}

stock void Time_MonthDay(int &month, int &day)
{
	char buffer[8];
	FormatTime(buffer, sizeof(buffer), "%m", GetTime());
	month = StringToInt(buffer);
	FormatTime(buffer, sizeof(buffer), "%d", GetTime());
	day = StringToInt(buffer);
}

stock int Time_Year()
{
	char buffer[8];
	FormatTime(buffer, sizeof(buffer), "%Y", GetTime());
	return StringToInt(buffer);
}

stock bool Season_IsActive(Season season)
{
	int month, day;
	Time_MonthDay(month, day);
	switch (season)
	{
		case Season_Lunar: return Lunar_IsActive(Time_Year(), month, day);
		case Season_Valentines: return month == 2 && day >= 10 && day <= 24;
		case Season_AprilFools: return month == 4 && day <= 8;
		case Season_RickMay: return (month == 4 && day >= 8) || month == 5;
		case Season_Birthday: return month == 8;
		case Season_Halloween: return month == 10 || (month == 11 && day <= 7);
		case Season_Christmas: return (month == 11 && day >= 25) || month == 12 || (month == 1 && day <= 5);
	}
	return false;
}

/** Shown under "Upcoming" in the half month before (legacy today menu rules). */
stock bool Season_IsUpcoming(Season season)
{
	int month, day;
	Time_MonthDay(month, day);
	switch (season)
	{
		case Season_Lunar: return Lunar_IsUpcoming(Time_Year(), month, day);
		case Season_Valentines: return month == 2 && day < 10;
		case Season_AprilFools: return month == 3 && day >= 15;
		case Season_RickMay: return month == 4 && day >= 15;
		case Season_Birthday: return month == 7 && day >= 15;
		case Season_Halloween: return month == 9 && day >= 15;
		case Season_Christmas: return month == 11 && day < 25;
	}
	return false;
}

/**
 * A timer that ends takes itself out of the per-player list. By handle and not
 * by player: one that starts while the player leaves runs when they are gone,
 * and the slot must not keep it for the next player.
 */
stock void Players_TimerEnded(Handle timers[MAXPLAYERS + 1], Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (timers[client] == timer)
		{
			timers[client] = null;
		}
	}
}

/** Not a bot, nor the farm target of the Idle server (#1950). */
stock bool Players_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client) && !TitanFarmTarget_Is(client);
}

/** The saved settings are here (Titan_LoadingUntil). */
stock bool Players_SettingsReady(int client)
{
	return g_bApi && TitanAPI_IsPlayerLoaded(client);
}

/** Tagged message (format is plugin text; remote/user text only as arguments). */
stock void Players_Reply(int client, const char[] format, any ...)
{
	char buffer[512];
	SetGlobalTransTarget(client);
	VFormat(buffer, sizeof(buffer), format, 3);
	if (client == 0)
	{
		PrintToServer("%s", buffer);
		return;
	}
	PrintToChat(client, "%s %s", CHAT_TAG, buffer);
}

/** `sm_servertype` (server config), "" when the cvar does not exist. */
stock bool Players_ServerTypeContains(const char[] needle)
{
	ConVar cv = FindConVar("sm_servertype");
	if (cv == null)
	{
		return false;
	}
	char type[64];
	cv.GetString(type, sizeof(type));
	return StrContains(type, needle, false) != -1;
}

stock bool Players_IsMvM()
{
	return GameRules_GetProp("m_bPlayingMannVsMachine") != 0;
}

stock bool Players_IsNormalMode()
{
	return !Players_ServerTypeContains("VS Saxton Hale") && !Players_ServerTypeContains("Freak Fortress")
		&& !Players_ServerTypeContains("Deathrun") && !Players_ServerTypeContains("Slender Fortress")
		&& !Players_ServerTypeContains("Prop Hunt");
}

stock int Players_CountHumans()
{
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Players_IsHuman(i))
		{
			count++;
		}
	}
	return count;
}

/** "[#1] Name" style 5-segment progress bar used by rank broadcasts (legacy T_RankCount). */
stock void Players_ProgressBar(float progress, char[] out, int maxlen)
{
	float part = progress * 100.0;
	strcopy(out, maxlen, part <= 33.0 ? "\x07d56767" : (part <= 66.0 ? "\x07ece97e" : "\x0767d773"));
	bool rest = false;
	for (int i = 0; i < 100; i += 5)
	{
		if (!rest && float(i) > part)
		{
			StrCat(out, maxlen, "\x07abaca6");
			rest = true;
		}
		StrCat(out, maxlen, "▬");
	}
}

/** KDR the legacy way (kills when no deaths). */
stock float Players_Kdr(int kills, int deaths)
{
	if (kills > 0 && deaths > 0)
	{
		return float(kills) / float(deaths);
	}
	return float(kills);
}
