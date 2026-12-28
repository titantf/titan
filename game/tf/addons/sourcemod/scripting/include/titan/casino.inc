// Shared stocks of the casino domain plugins (titan-casino, titan-bounty).
// Stocks only: no natives, no forwards, no state. Owned by
// the casino domain (docs/game/ARCHITECTURE.md §15.2).
#if defined _titan_casino_included
 #endinput
#endif
#define _titan_casino_included

#include <sourcemod>
#include <sdktools>
#include <titan/api>
#include <titan/common/tag>
#include <titan/common/chat>
#include <titan/common/format>
#undef REQUIRE_PLUGIN
#include <titan/chat>
#define REQUIRE_PLUGIN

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
#define CASINO_TAG          TITAN_TAG

/** Most whole dollars Casino_ParseCents takes: their cents still fit a 32-bit cell. */
#define CASINO_PARSE_MAX_DOLLARS 20000000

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
			whole = whole * 10 + (buf[i] - '0');
			if (whole > CASINO_PARSE_MAX_DOLLARS)
			{
				return false;
			}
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

/** "1,250.50" from cents: Titan_FormatCredits without its currency sign, which the texts here write themselves. */
stock void Casino_Money(int cents, char[] out, int maxlen)
{
	Titan_FormatCredits(cents, out, maxlen);
	ReplaceStringEx(out, maxlen, "$", "");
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

/** Parse a whole number of Lucky Coins typed by a player ("250", "1,250"): digits and commas only. */
stock bool Casino_ParseCoins(const char[] text, int &coins)
{
	char buf[32];
	strcopy(buf, sizeof(buf), text);
	TrimString(buf);
	StripQuotes(buf);
	ReplaceString(buf, sizeof(buf), ",", "");
	int len = strlen(buf);
	if (len == 0 || len > 9)
	{
		return false;
	}
	for (int i = 0; i < len; i++)
	{
		if (!IsCharNumeric(buf[i]))
		{
			return false;
		}
	}
	coins = StringToInt(buf);
	return true;
}

/** "1,250 Lucky Coins", "1 Lucky Coin". */
stock void Casino_CoinsText(int coins, char[] out, int maxlen)
{
	char amount[24];
	Titan_FormatAmount(coins, amount, sizeof(amount));
	Format(out, maxlen, "%s Lucky Coin%s", amount, coins == 1 ? "" : "s");
}

/** Lucky Coins from the snapshot (wallet.luckycoins); 0 when unknown. */
stock int Casino_LuckyCoins(int client)
{
	int value = 0;
	if (!TitanAPI_GetInt(client, "wallet.luckycoins", value))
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

/**
 * Styled player name (titan-chat title, tags, name colour), ending in white; without
 * titan-chat the team-coloured name (team colour via \x03 is unreliable outside SayText2).
 */
stock void Casino_Name(int client, char[] out, int maxlen)
{
	if (!Casino_IsHuman(client))
	{
		strcopy(out, maxlen, "Someone");
		return;
	}
	int team = GetClientTeam(client);
	TitanChat_StyledName(client, out, maxlen, team == 2 ? "\x07FF4040" : (team == 3 ? "\x0799CCFF" : CASINO_WHITE));
}

/** Chat to one human (format controlled by the plugin). */
stock void Casino_Chat(int client, const char[] format, any ...)
{
	if (!Casino_IsHuman(client))
	{
		return;
	}
	char buffer[TITAN_CHAT_FULL_BYTES];
	SetGlobalTransTarget(client);
	VFormat(buffer, sizeof(buffer), format, 3);
	Titan_PrintLine(client, CASINO_WHITE, buffer);
}

/** Tagged chat to one human. */
stock void Casino_Reply(int client, const char[] format, any ...)
{
	if (!Casino_IsHuman(client))
	{
		return;
	}
	char buffer[TITAN_CHAT_FULL_BYTES];
	SetGlobalTransTarget(client);
	VFormat(buffer, sizeof(buffer), format, 3);
	Titan_PrintLine(client, CASINO_TAG, buffer);
}

/** Chat to every human. */
stock void Casino_ChatAll(const char[] format, any ...)
{
	char buffer[TITAN_CHAT_FULL_BYTES];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Casino_IsHuman(i))
		{
			SetGlobalTransTarget(i);
			VFormat(buffer, sizeof(buffer), format, 2);
			Titan_PrintLine(i, CASINO_WHITE, buffer);
		}
	}
}

/** Item message to every human who keeps item notifications on (legacy PrintItemMessageAll). */
stock void Casino_ItemMessageAll(const char[] format, any ...)
{
	char buffer[TITAN_CHAT_FULL_BYTES];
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
		Titan_PrintLine(i, "\x01", buffer);
	}
}

/** Player-facing text for a rejected/expired/offline casino event. */
stock void Casino_FailureText(TitanEventStatus status, const char[] code, char[] out, int maxlen)
{
	if (status == TitanEvent_Expired || status == TitanEvent_Offline || status == TitanEvent_Dropped)
	{
		strcopy(out, maxlen, "The arcade is temporarily unavailable. You were not charged.");
	}
	else if (StrEqual(code, "INSUFFICIENT_FUNDS"))
	{
		strcopy(out, maxlen, "You do not have enough money to do that.");
	}
	else if (StrEqual(code, "NOT_ENOUGH_LUCKY_COINS"))
	{
		strcopy(out, maxlen, "You do not have enough Lucky Coins to do that.");
	}
	else if (StrEqual(code, "P2P_DAILY_LIMIT"))
	{
		strcopy(out, maxlen, "The daily limit for losses between players is reached. Please try again tomorrow.");
	}
	else if (StrEqual(code, "P2P_PAIR_LIMIT"))
	{
		strcopy(out, maxlen, "You two have played enough battles today. Please try again tomorrow.");
	}
	else if (StrEqual(code, "NOT_PRESENT"))
	{
		strcopy(out, maxlen, "The target has left the server and is no longer valid.");
	}
	else if (StrEqual(code, "STAKES_CLOSED"))
	{
		strcopy(out, maxlen, "Bets with money are closed for now. You were not charged.");
	}
	else if (StrEqual(code, "NEW_ACCOUNT_HOLD"))
	{
		strcopy(out, maxlen, "New accounts can spend credits but not send or trade them yet. You were not charged.");
	}
	else if (StrEqual(code, "TRADE_BANNED"))
	{
		strcopy(out, maxlen, "You have a trade ban. You can do this again when it ends.");
	}
	else if (StrEqual(code, "PARTNER_BANNED"))
	{
		strcopy(out, maxlen, "The other player cannot trade right now. You were not charged.");
	}
	else if (StrEqual(code, "FORBIDDEN_TYPE"))
	{
		strcopy(out, maxlen, "The arcade is only available on official servers.");
	}
	else if (StrEqual(code, "BUDGET_EXCEEDED") || StrEqual(code, "RATE_LIMITED"))
	{
		strcopy(out, maxlen, "The arcade is busy right now. Please try again later.");
	}
	else
	{
		strcopy(out, maxlen, "That did not work. Please try again later.");
	}
}
