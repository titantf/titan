// Shared number formatting stocks (ported from titan/stock/number.sp; buffers instead of
// array returns). FROZEN for domains (§10.1.1).
#if defined _titan_common_number_included
 #endinput
#endif
#define _titan_common_number_included

/** 1234567 → "1,234,567". */
stock void Titan_FormatNumber(int value, char[] out, int maxlen, int separator = ',')
{
	char digits[16];
	IntToString(value < 0 ? -value : value, digits, sizeof(digits));
	int len = strlen(digits);
	int pos = 0;
	if (value < 0 && pos < maxlen - 1)
	{
		out[pos++] = '-';
	}
	for (int i = 0; i < len && pos < maxlen - 1; i++)
	{
		if (i > 0 && (len - i) % 3 == 0 && pos < maxlen - 1)
		{
			out[pos++] = separator;
		}
		out[pos++] = digits[i];
	}
	out[pos] = '\0';
}

/** 1500 → "1.5K", 2000000 → "2M" (legacy BigNumbersToString). */
stock void Titan_FormatBigNumber(int value, char[] out, int maxlen, bool caps = true)
{
	if (value < 1000)
	{
		Titan_FormatNumber(value, out, maxlen);
		return;
	}
	float v = float(value);
	char suffix[2];
	if (value < 1000000)
	{
		v /= 1000.0;
		strcopy(suffix, sizeof(suffix), caps ? "K" : "k");
	}
	else if (value < 1000000000)
	{
		v /= 1000000.0;
		strcopy(suffix, sizeof(suffix), caps ? "M" : "m");
	}
	else
	{
		v /= 1000000000.0;
		strcopy(suffix, sizeof(suffix), caps ? "B" : "b");
	}
	Format(out, maxlen, "%.1f%s", v, suffix);
	ReplaceString(out, maxlen, ".0", "");
}

/** 1 → "1st", 12 → "12th", 23 → "23rd". */
stock void Titan_Ordinal(int value, char[] out, int maxlen)
{
	int mod100 = value % 100;
	if (value <= 0)
	{
		Format(out, maxlen, "%d", value);
		return;
	}
	if (mod100 >= 11 && mod100 <= 13)
	{
		Format(out, maxlen, "%dth", value);
		return;
	}
	switch (value % 10)
	{
		case 1: Format(out, maxlen, "%dst", value);
		case 2: Format(out, maxlen, "%dnd", value);
		case 3: Format(out, maxlen, "%drd", value);
		default: Format(out, maxlen, "%dth", value);
	}
}
