// Helpers shared by the quests-law plugins (titan-law, titan-quests,
// titan-battlepass, titan-missions). Replaces the bits of the legacy
// titan/stock/gamemode.sp and titan/item/function/message.sp they used.
// Stateless; every plugin keeps its own copy at compile time.

#include <titan/common/aot-side>
#include <titan/common/chat>
#include <titan/common/mapname>
#include <titan/nopay>
#undef REQUIRE_PLUGIN
#include <titan/chat>
#define REQUIRE_PLUGIN

#define QL_COLOR_MYTHIC "\x07FFD700"
#define QL_COLOR_RED "\x07FF3F3F"
#define QL_COLOR_BLUE "\x0799CCFF"
#define QL_COLOR_WHITE "\x01"
#define QL_COLOR_GREY "\x07CCCCCC"

/** Legacy `sm_servertype` (set by the server plugins), "" when absent. */
stock void QL_GetServerType(char[] out, int maxlen)
{
	static ConVar serverType = null;
	if (serverType == null)
	{
		serverType = FindConVar("sm_servertype");
	}
	if (serverType == null)
	{
		out[0] = '\0';
		return;
	}
	serverType.GetString(out, maxlen);
}

stock bool QL_ServerTypeContains(const char[] needle)
{
	char type[64];
	QL_GetServerType(type, sizeof(type));
	return StrContains(type, needle) != -1;
}

stock bool QL_MapContains(const char[] needle)
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	return StrContains(map, needle) != -1;
}

/** Idle / sandbox servers: play pays nothing (include/titan/nopay.inc, #1728). */
stock bool QL_IsFarm()
{
	return TitanNoPay_Is();
}

/** Development servers (legacy g_bIsDev): the law engine is silent there. */
stock bool QL_IsDev()
{
	return QL_ServerTypeContains("Dev");
}

stock bool QL_IsMvM()
{
	char type[64];
	QL_GetServerType(type, sizeof(type));
	return QL_MapContains("mvm_") || StrEqual(type, "Attack on Teufort");
}

stock bool QL_IsMachineAttacks()
{
	return QL_MapContains("mvm_ma_");
}

stock bool QL_IsBossMode()
{
	return QL_ServerTypeContains("VS Saxton Hale") || QL_ServerTypeContains("Deathrun") || QL_ServerTypeContains("Freak Fortress");
}

stock bool QL_IsSlender()
{
	return QL_ServerTypeContains("Slender Fortress");
}

stock bool QL_IsZombie()
{
	return QL_ServerTypeContains("Zombie");
}

/**
 * Team every human plays on in one-team modes (legacy g_iGetSingleTeam), else -1. MvM: RED, or BLU where Attack on
 * Teufort has them (#3606). A plugin that calls this calls Titan_MarkAotOptional() too.
 */
stock int QL_SingleTeam()
{
	if (QL_IsMvM())
	{
		return Titan_HumanTeam();
	}
	if (QL_IsBossMode() || QL_IsSlender())
	{
		return view_as<int>(TFTeam_Red);
	}
	if (Titan_MapStarts("bowl_"))
	{
		return view_as<int>(TFTeam_Blue);
	}
	return -1;
}

stock bool QL_IsHuman(int client)
{
#if defined TITAN_BOTTEST // game/tests/contract-bots.sh: a bot with this name plays a person, never in a release
	char testName[8];
	if (client > 0 && client <= MaxClients && IsClientInGame(client) && IsFakeClient(client) && GetClientName(client, testName, sizeof(testName))
		&& strncmp(testName, "Person", 6) == 0)
	{
		return true;
	}
#endif
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client)
		&& !IsClientSourceTV(client) && !IsClientReplay(client);
}

stock int QL_CountHumans()
{
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (QL_IsHuman(client))
		{
			count++;
		}
	}
	return count;
}

/** Styled player name (#747), the plain name in its team colour without titan-chat. */
stock void QL_FormatName(int client, char[] out, int maxlen)
{
	int team = GetClientTeam(client);
	TitanChat_StyledName(client, out, maxlen, team == 2 ? QL_COLOR_RED : (team == 3 ? QL_COLOR_BLUE : QL_COLOR_GREY));
}

/** Setting with a default when the snapshot is not there (yet). */
stock bool QL_SettingEnabled(int client, const char[] key, bool fallback = true)
{
	int value;
	if (!TitanAPI_GetSetting(client, key, value))
	{
		return fallback;
	}
	return value != 0;
}

/**
 * Item / reward broadcast to every human with `itemNotifications` on (legacy
 * PrintItemMessageAll). Rare events only: it reads the setting per player.
 * `format` is plugin-controlled; remote text must be passed as "%s".
 */
stock void QL_PrintItemMessageAll(const char[] format, any ...)
{
	char buffer[TITAN_CHAT_FULL_BYTES];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!QL_IsHuman(client) || !QL_SettingEnabled(client, "itemNotifications"))
		{
			continue;
		}
		SetGlobalTransTarget(client);
		VFormat(buffer, sizeof(buffer), format, 2);
		Titan_PrintLine(client, QL_COLOR_WHITE, buffer);
	}
}

/** "1,234" */
stock void QL_Number(int value, char[] out, int maxlen)
{
	Titan_FormatNumber(value, out, maxlen);
}

/** Remaining time like the legacy menus ("12 mins", "2 hours", "0 sec"). */
stock void QL_Remaining(int seconds, char[] out, int maxlen)
{
	if (seconds <= 0)
	{
		strcopy(out, maxlen, "0 sec");
	}
	else if (seconds == 1)
	{
		strcopy(out, maxlen, "1 sec");
	}
	else if (seconds < 60)
	{
		Format(out, maxlen, "%d secs", seconds);
	}
	else if (seconds < 120)
	{
		Format(out, maxlen, "%d min", seconds / 60);
	}
	else if (seconds < 3600)
	{
		Format(out, maxlen, "%d mins", seconds / 60);
	}
	else if (seconds < 7200)
	{
		Format(out, maxlen, "%d hour", seconds / 3600);
	}
	else
	{
		Format(out, maxlen, "%d hours", seconds / 3600);
	}
}
