// titan-admin: SteamID conversion for ban identities ("STEAM_0:1:123",
// "[U:1:246]" or a SteamID64) without 64-bit integers (decimal string math).

#define STEAMID64_BASE "76561197960265728"

/** a + b for non-negative decimal strings. */
static void SteamId_AddDecimal(const char[] a, const char[] b, char[] out, int maxlen)
{
	char tmp[32];
	int la = strlen(a), lb = strlen(b), carry, pos;
	for (int i = 0; i < 31 && (i < la || i < lb || carry); i++)
	{
		int da = i < la ? view_as<int>(a[la - 1 - i]) - '0' : 0;
		int db = i < lb ? view_as<int>(b[lb - 1 - i]) - '0' : 0;
		int sum = da + db + carry;
		tmp[pos++] = '0' + (sum % 10);
		carry = sum / 10;
	}
	int n = 0;
	for (int i = pos - 1; i >= 0 && n < maxlen - 1; i--)
	{
		out[n++] = tmp[i];
	}
	out[n] = '\0';
}

static bool SteamId_IsDigits(const char[] text)
{
	int len = strlen(text);
	if (len == 0 || len > 20)
	{
		return false;
	}
	for (int i = 0; i < len; i++)
	{
		if (!IsCharNumeric(text[i]))
		{
			return false;
		}
	}
	return true;
}

/** Any SourceMod ban identity → SteamID64 (false for IPs and malformed ids). */
bool SteamId_To64(const char[] identity, char[] out, int maxlen)
{
	char account[24];
	if (StrContains(identity, "STEAM_", false) == 0)
	{
		char parts[3][16];
		if (ExplodeString(identity[6], ":", parts, sizeof(parts), sizeof(parts[])) != 3
			|| !SteamId_IsDigits(parts[1]) || !SteamId_IsDigits(parts[2]))
		{
			return false;
		}
		// accountId = Z * 2 + Y  (computed as Z + Z + Y on strings)
		char twice[24];
		SteamId_AddDecimal(parts[2], parts[2], twice, sizeof(twice));
		SteamId_AddDecimal(twice, parts[1], account, sizeof(account));
	}
	else if (identity[0] == '[' && (identity[1] == 'U' || identity[1] == 'u') && identity[2] == ':')
	{
		char parts[3][16];
		char inner[40];
		strcopy(inner, sizeof(inner), identity[1]);
		int close = FindCharInString(inner, ']');
		if (close != -1)
		{
			inner[close] = '\0';
		}
		if (ExplodeString(inner, ":", parts, sizeof(parts), sizeof(parts[])) != 3 || !SteamId_IsDigits(parts[2]))
		{
			return false;
		}
		strcopy(account, sizeof(account), parts[2]);
	}
	else if (SteamId_IsDigits(identity) && strlen(identity) == 17)
	{
		strcopy(out, maxlen, identity);
		return true;
	}
	else
	{
		return false;
	}
	SteamId_AddDecimal(STEAMID64_BASE, account, out, maxlen);
	return strlen(out) == 17;
}
