// Shared display formatting (currencies). FROZEN for domains (§10.1.1).
#if defined _titan_common_format_included
 #endinput
#endif
#define _titan_common_format_included

#include <titan/common/number>

/** Credits are stored in integer cents: 125050 → "$1,250.50". */
stock void Titan_FormatCredits(int cents, char[] out, int maxlen)
{
	char whole[24];
	int abs = cents < 0 ? -cents : cents;
	Titan_FormatNumber(abs / 100, whole, sizeof(whole));
	Format(out, maxlen, "%s$%s.%02d", cents < 0 ? "-" : "", whole, abs % 100);
}

/** Gems / lucky coins / tokens: plain grouped integers. */
stock void Titan_FormatAmount(int amount, char[] out, int maxlen)
{
	Titan_FormatNumber(amount, out, maxlen);
}
