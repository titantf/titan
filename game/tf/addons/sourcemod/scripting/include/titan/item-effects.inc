// Text item types (Prefix Divider, Hud Title, Join, Join Team and Leave
// Message, Death Card, Spectator Tag, *DEAD* Tag, Chat Bubble): reading an
// equipped item's text from the loadout snapshot and the checks every plugin
// repeats before it shows one.
//
// The server decides what may be shown: it refuses bad item texts and bad
// player texts and sends `loadout.slots.<key>.function` as "#RRGGBB|text"
// (or "" when nothing may show). The checks here are the cheap second line:
// palette colour, length, no control bytes (chat colour codes), blocklist.
// Data (limits, palette, symbols, blocklist) is generated from @hype/contracts
// into item-effects-data.inc.
#if defined _titan_item_effects_included
 #endinput
#endif
#define _titan_item_effects_included

#include <titan/item-effects-data>

/** "#RRGGBB|" plus 80 characters of up to 4 bytes. */
#define TITAN_FX_FN_LEN 352
#define TITAN_FX_TEXT_LEN 328
#define TITAN_FX_COLOR_LEN 8

/** Number of characters (UTF-8 code points) of a text. */
stock int TitanFx_CharCount(const char[] text)
{
	int count = 0;
	for (int i = 0; text[i] != '\0'; i++)
	{
		if ((text[i] & 0xC0) != 0x80)
		{
			count++;
		}
	}
	return count;
}

stock bool TitanFx_IsPaletteColor(const char[] hex)
{
	for (int i = 0; i < sizeof(g_sTitanFxPalette); i++)
	{
		if (StrEqual(g_sTitanFxPalette[i], hex, false))
		{
			return true;
		}
	}
	return false;
}

/** Whether `text` is 1 to TITAN_FX_DIVIDER_MAX of the allowed divider symbols. */
stock bool TitanFx_IsDivider(const char[] text)
{
	int count = 0;
	int i = 0;
	while (text[i] != '\0')
	{
		int matched = 0;
		for (int s = 0; s < sizeof(g_sTitanFxDividerSymbols) && matched == 0; s++)
		{
			int len = strlen(g_sTitanFxDividerSymbols[s]);
			if (strncmp(text[i], g_sTitanFxDividerSymbols[s], len) == 0)
			{
				matched = len;
			}
		}
		if (matched == 0)
		{
			return false;
		}
		i += matched;
		count++;
	}
	return count >= 1 && count <= TITAN_FX_DIVIDER_MAX;
}

/** Whether the text holds a blocked word or fragment (letters a-z only, case folded). */
stock bool TitanFx_IsBlocked(const char[] text)
{
	char squashed[TITAN_FX_TEXT_LEN];
	char word[TITAN_FX_TEXT_LEN];
	int s = 0;
	int w = 0;
	for (int i = 0; ; i++)
	{
		int c = text[i];
		bool letter = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
		if (letter)
		{
			c = CharToLower(c);
			if (s < sizeof(squashed) - 1)
			{
				squashed[s++] = c;
			}
			if (w < sizeof(word) - 1)
			{
				word[w++] = c;
			}
			continue;
		}
		if (w > 0)
		{
			word[w] = '\0';
			for (int b = 0; b < sizeof(g_sTitanFxBlockedWords); b++)
			{
				if (StrEqual(word, g_sTitanFxBlockedWords[b]))
				{
					return true;
				}
			}
			w = 0;
		}
		if (c == '\0')
		{
			break;
		}
	}
	squashed[s] = '\0';
	for (int b = 0; b < sizeof(g_sTitanFxBlockedFragments); b++)
	{
		if (StrContains(squashed, g_sTitanFxBlockedFragments[b]) != -1)
		{
			return true;
		}
	}
	return false;
}

/** Whether a text may be shown: not empty, within `maxChars`, no control bytes, not blocked. */
stock bool TitanFx_IsShowable(const char[] text, int maxChars)
{
	if (text[0] == '\0' || TitanFx_CharCount(text) > maxChars)
	{
		return false;
	}
	for (int i = 0; text[i] != '\0'; i++)
	{
		if (text[i] > 0 && text[i] < 0x20)
		{
			return false;
		}
	}
	return !TitanFx_IsBlocked(text);
}

/**
 * Split and check an effective function "#RRGGBB|text". `color` gets RRGGBB.
 * False (and both outputs empty) when it may not be shown.
 */
stock bool TitanFx_Parse(const char[] fn, int maxChars, bool divider, char[] color, int colorLen, char[] text, int textLen)
{
	color[0] = '\0';
	text[0] = '\0';
	if (fn[0] != '#' || strlen(fn) < 9 || fn[7] != '|')
	{
		return false;
	}
	char hex[TITAN_FX_COLOR_LEN];
	strcopy(hex, 7, fn[1]);
	if (!TitanFx_IsPaletteColor(hex))
	{
		return false;
	}
	char value[TITAN_FX_TEXT_LEN];
	strcopy(value, sizeof(value), fn[8]);
	bool ok = divider ? TitanFx_IsDivider(value) : TitanFx_IsShowable(value, maxChars);
	if (!ok)
	{
		return false;
	}
	strcopy(color, colorLen, hex);
	strcopy(text, textLen, value);
	return true;
}

/** Read and check the equipped text item of slot `key` (TITAN_FX_SLOT_*). */
stock bool TitanFx_Read(int client, const char[] key, int maxChars, bool divider, char[] color, int colorLen, char[] text, int textLen)
{
	char path[64], fn[TITAN_FX_FN_LEN];
	Format(path, sizeof(path), "loadout.slots.%s.function", key);
	if (!TitanAPI_GetString(client, path, fn, sizeof(fn)))
	{
		color[0] = '\0';
		text[0] = '\0';
		return false;
	}
	return TitanFx_Parse(fn, maxChars, divider, color, colorLen, text, textLen);
}

/** Copy `value` without control bytes (a player name inside a template). */
stock void TitanFx_CopyPlain(const char[] value, char[] out, int maxlen)
{
	int j = 0;
	for (int i = 0; value[i] != '\0' && j < maxlen - 1; i++)
	{
		if (value[i] < 0 || value[i] >= 0x20)
		{
			out[j++] = value[i];
		}
	}
	out[j] = '\0';
}

/**
 * Fill {name} and {team} in one pass: a player called "{team}" stays
 * "{team}". The template is already checked; the values are copied plain.
 */
stock void TitanFx_Render(const char[] template, const char[] name, const char[] team, char[] out, int maxlen)
{
	char plainName[MAX_NAME_LENGTH], plainTeam[32];
	TitanFx_CopyPlain(name, plainName, sizeof(plainName));
	TitanFx_CopyPlain(team, plainTeam, sizeof(plainTeam));
	out[0] = '\0';
	int j = 0;
	for (int i = 0; template[i] != '\0' && j < maxlen - 1; i++)
	{
		if (strncmp(template[i], "{name}", 6) == 0)
		{
			StrCat(out, maxlen, plainName);
			j = strlen(out);
			i += 5;
			continue;
		}
		if (strncmp(template[i], "{team}", 6) == 0)
		{
			StrCat(out, maxlen, plainTeam);
			j = strlen(out);
			i += 5;
			continue;
		}
		out[j++] = template[i];
		out[j] = '\0';
	}
}

/** Team name for {team}: RED, BLU or Spectator. */
stock void TitanFx_TeamName(int team, char[] out, int maxlen)
{
	switch (team)
	{
		case 2: strcopy(out, maxlen, "RED");
		case 3: strcopy(out, maxlen, "BLU");
		default: strcopy(out, maxlen, "Spectator");
	}
}
