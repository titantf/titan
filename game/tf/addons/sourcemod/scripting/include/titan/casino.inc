// Shared stocks of the casino domain plugins (titan-casino, titan-bounty,
// titan-minigames). Stocks only: no natives, no forwards, no state. Owned by
// the casino domain (docs/game/ARCHITECTURE.md §15.2).
#if defined _titan_casino_included
 #endinput
#endif
#define _titan_casino_included

#include <sourcemod>
#include <sdktools>
#include <titan/api>

/* Legacy morecolors palette (include/morecolors.inc "titan*" entries) as TF2 \x07 escapes. */
#define CASINO_WHITE        "\x07FFFFFF"
#define CASINO_BLUE         "\x074BDEFF"
#define CASINO_GREEN        "\x07CF7336"
#define CASINO_GREEN2       "\x0764E765"
#define CASINO_GREY         "\x07C8CBC2"
#define CASINO_LIGHTYELLOW  "\x07E0DA66"
#define CASINO_RED          "\x07E76464"
#define CASINO_THISTLE      "\x07D8BFD8"
#define CASINO_DEEPPINK     "\x07FF1493"
#define CASINO_MYTHIC       "\x07FFD700"
#define CASINO_TAG          "\x074BDEFF[Titan]\x07FFFFFF "

#define CASINO_SND_CHEER    "passtime/crowd_cheer.wav"
#define CASINO_SND_BOO      "passtime/crowd_boo.wav"

/** Kill a timer handle and null the variable (common/handle.inc is not -E clean). */
stock void Casino_ClearTimer(Handle &timer)
{
	if (timer != null)
	{
		KillTimer(timer);
		timer = null;
	}
}

/** True for a connected human (no bots, SourceTV or replay). */
stock bool Casino_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client)
		&& !IsFakeClient(client) && !IsClientSourceTV(client) && !IsClientReplay(client);
}

/** Hold-to-view scoreboard hides HUD text (legacy Client_NotInScore). */
stock bool Casino_NotInScore(int client)
{
	return (GetClientButtons(client) & IN_SCORE) == 0;
}

/**
 * Parse a dollar amount typed by a player ("12", "12.9", "12.99") into cents.
 * Digits and one '.' only (legacy IsDigitsOnly + StringToFloat), at most 2 decimals.
 */
stock bool Casino_ParseCents(const char[] text, int &cents)
{
	char buf[32];
	strcopy(buf, sizeof(buf), text);
	TrimString(buf);
	StripQuotes(buf);
	int len = strlen(buf);
	if (len == 0 || len > 12)
	{
		return false;
	}
	int whole = 0, frac = 0, fracDigits = 0;
	bool dot = false, digits = false;
	for (int i = 0; i < len; i++)
	{
		if (buf[i] == '.')
		{
			if (dot)
			{
				return false;
			}
			dot = true;
			continue;
		}
		if (!IsCharNumeric(buf[i]))
		{
			return false;
		}
		digits = true;
		if (dot)
		{
			if (fracDigits >= 2)
			{
				return false;
			}
			frac = frac * 10 + (buf[i] - '0');
			fracDigits++;
		}
		else
		{
			if (whole > 100000000)
			{
				return false;
			}
			whole = whole * 10 + (buf[i] - '0');
		}
	}
	if (!digits)
	{
		return false;
	}
	if (fracDigits == 1)
	{
		frac *= 10;
	}
	cents = whole * 100 + frac;
	return true;
}

/** "12.34" from cents (no currency sign, no grouping: legacy "$%.2f"). */
stock void Casino_Money(int cents, char[] out, int maxlen)
{
	int abs = cents < 0 ? -cents : cents;
	Format(out, maxlen, "%s%d.%02d", cents < 0 ? "-" : "", abs / 100, abs % 100);
}

/** Credits balance from the snapshot (wallet.credits, cents); 0 when unknown. */
stock int Casino_Credits(int client)
{
	int value = 0;
	if (!TitanAPI_GetInt(client, "wallet.credits", value))
	{
		return 0;
	}
	return value;
}

/** Client of a SteamID64 (0 when not in game). */
stock int Casino_ClientOf(const char[] steamId64)
{
	if (steamId64[0] == '\0')
	{
		return 0;
	}
	return TitanAPI_FindClientBySteamId64(steamId64);
}

/** Player name coloured like a chat name (team colour via \x03 is unreliable outside SayText2). */
stock void Casino_Name(int client, char[] out, int maxlen)
{
	if (!Casino_IsHuman(client))
	{
		strcopy(out, maxlen, "Someone");
		return;
	}
	int team = GetClientTeam(client);
	Format(out, maxlen, "%s%N%s", team == 2 ? "\x07FF4040" : (team == 3 ? "\x0799CCFF" : CASINO_WHITE), client, CASINO_WHITE);
}

/** Chat to one human (format controlled by the plugin). */
stock void Casino_Chat(int client, const char[] format, any ...)
{
	if (!Casino_IsHuman(client))
	{
		return;
	}
	char buffer[254];
	SetGlobalTransTarget(client);
	VFormat(buffer, sizeof(buffer), format, 3);
	PrintToChat(client, "%s%s", CASINO_WHITE, buffer);
}

/** Tagged chat to one human. */
stock void Casino_Reply(int client, const char[] format, any ...)
{
	if (!Casino_IsHuman(client))
	{
		return;
	}
	char buffer[254];
	SetGlobalTransTarget(client);
	VFormat(buffer, sizeof(buffer), format, 3);
	PrintToChat(client, "%s%s", CASINO_TAG, buffer);
}

/** Chat to every human. */
stock void Casino_ChatAll(const char[] format, any ...)
{
	char buffer[254];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Casino_IsHuman(i))
		{
			SetGlobalTransTarget(i);
			VFormat(buffer, sizeof(buffer), format, 2);
			PrintToChat(i, "%s%s", CASINO_WHITE, buffer);
		}
	}
}

/** Item message to every human who keeps item notifications on (legacy PrintItemMessageAll). */
stock void Casino_ItemMessageAll(const char[] format, any ...)
{
	char buffer[254];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Casino_IsHuman(i))
		{
			continue;
		}
		int enabled = 1;
		if (TitanAPI_GetSetting(i, "itemNotifications", enabled) && enabled == 0)
		{
			continue;
		}
		SetGlobalTransTarget(i);
		VFormat(buffer, sizeof(buffer), format, 2);
		PrintToChat(i, "\x01%s", buffer);
	}
}

/** Player-facing text for a rejected/expired/offline casino event. */
stock void Casino_FailureText(TitanEventStatus status, const char[] code, char[] out, int maxlen)
{
	if (status == TitanEvent_Expired || status == TitanEvent_Offline || status == TitanEvent_Dropped)
	{
		strcopy(out, maxlen, "The casino is temporarily unavailable. You were not charged.");
	}
	else if (StrEqual(code, "INSUFFICIENT_FUNDS"))
	{
		strcopy(out, maxlen, "You do not have enough money to do that.");
	}
	else if (StrEqual(code, "NOT_PRESENT"))
	{
		strcopy(out, maxlen, "The target has left the server and is no longer valid.");
	}
	else if (StrEqual(code, "FORBIDDEN_TYPE"))
	{
		strcopy(out, maxlen, "The casino is only available on official servers.");
	}
	else if (StrEqual(code, "BUDGET_EXCEEDED") || StrEqual(code, "RATE_LIMITED"))
	{
		strcopy(out, maxlen, "The casino is busy right now. Please try again later.");
	}
	else
	{
		Format(out, maxlen, "The request failed (%s).", code);
	}
}
