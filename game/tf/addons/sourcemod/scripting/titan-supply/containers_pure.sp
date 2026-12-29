// titan-supply: the pure part of the searchable containers (containers.sp, #339,
// #179): when one comes and what players read about a search. Included by
// titan-supply.sp before globals.sp and by tests/test-titan-supply.sp. Needs
// <titan/common/number> and <titan/common/format> first.

/** `roll` is 1 to 100, `chance` a percent. Never more than `most` alive. */
bool Container_Comes(int roll, int chance, int alive, int most)
{
	return alive < most && roll <= chance;
}

static void Container_AddFind(char[] out, int maxlen, int count, const char[] one, const char[] many)
{
	if (count <= 0)
	{
		return;
	}
	char number[24];
	Titan_FormatNumber(count, number, sizeof(number));
	Format(out, maxlen, "%s%s%s %s", out, out[0] == '\0' ? "" : ", ", number, count == 1 ? one : many);
}

/**
 * What a search gave when it was no item: "3 gems", "1 lucky coin", "1,250 XP". "$0.90" when the player
 * turns new gems into credits (setting autoConvert): `gems` is 0 then. Empty when it gave nothing.
 */
void Container_FindText(int gems, int cents, int luckyCoins, int xp, char[] out, int maxlen)
{
	out[0] = '\0';
	Container_AddFind(out, maxlen, gems, "gem", "gems");
	if (cents > 0)
	{
		char credits[32];
		Titan_FormatCredits(cents, credits, sizeof(credits));
		Format(out, maxlen, "%s%s%s", out, out[0] == '\0' ? "" : ", ", credits);
	}
	Container_AddFind(out, maxlen, luckyCoins, "lucky coin", "lucky coins");
	Container_AddFind(out, maxlen, xp, "XP", "XP");
}
