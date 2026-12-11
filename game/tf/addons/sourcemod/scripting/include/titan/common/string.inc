// Shared stateless string stocks (ported from titan/stock/string.sp, hex.sp).
// FROZEN for domains (docs/game/ARCHITECTURE.md §10.1.1): additions go through the foundation.
#if defined _titan_common_string_included
 #endinput
#endif
#define _titan_common_string_included

stock void Titan_StringToUpper(char[] text)
{
	for (int i = 0; text[i] != '\0'; i++)
	{
		text[i] = CharToUpper(text[i]);
	}
}

stock void Titan_StringToLower(char[] text)
{
	for (int i = 0; text[i] != '\0'; i++)
	{
		text[i] = CharToLower(text[i]);
	}
}

stock int Titan_CountChar(const char[] text, int c)
{
	int count = 0;
	for (int i = 0; text[i] != '\0'; i++)
	{
		if (text[i] == c)
		{
			count++;
		}
	}
	return count;
}

/** True for "", whitespace-only strings. */
stock bool Titan_IsStringEmpty(const char[] text)
{
	for (int i = 0; text[i] != '\0'; i++)
	{
		if (!IsCharSpace(text[i]))
		{
			return false;
		}
	}
	return true;
}

stock bool Titan_IsValidHex(const char[] text)
{
	if (text[0] == '\0')
	{
		return false;
	}
	for (int i = 0; text[i] != '\0'; i++)
	{
		int c = CharToLower(text[i]);
		if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')))
		{
			return false;
		}
	}
	return true;
}

/** Remove "#RRGGBB" color codes (legacy RemoveHEX). */
stock void Titan_RemoveHexColors(char[] text, int maxlen)
{
	int out = 0;
	int len = strlen(text);
	for (int i = 0; i < len && out < maxlen - 1; i++)
	{
		if (text[i] == '#' && i + 6 < len + 0)
		{
			bool hex = true;
			for (int j = 1; j <= 6 && hex; j++)
			{
				int c = CharToLower(text[i + j]);
				hex = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f');
			}
			if (hex)
			{
				i += 6;
				continue;
			}
		}
		text[out++] = text[i];
	}
	text[out] = '\0';
}

/** Cut `text` to `maxChars` characters (UTF-8 safe) and append "…" when cut. */
stock void Titan_Truncate(char[] text, int maxlen, int maxChars)
{
	int chars = 0;
	for (int i = 0; text[i] != '\0'; )
	{
		int bytes = IsCharMB(text[i]);
		if (bytes == 0)
		{
			bytes = 1;
		}
		if (chars == maxChars)
		{
			text[i] = '\0';
			StrCat(text, maxlen, "...");
			return;
		}
		chars++;
		i += bytes;
	}
}
