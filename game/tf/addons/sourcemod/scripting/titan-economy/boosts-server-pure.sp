// titan-economy: the text of the server's boost level (#6311) as pure string
// work, tested in tests/test-titan-economy-boosts.sp. No game calls here. The
// numbers and the perk texts come from the API.

/** Seconds after a map start in which the first bootstrap is the load of the map. */
#define BOOSTS_LOAD_SECONDS 60.0

/**
 * Whether a level that went from `before` (-1 = not known yet) to `now` gets a
 * chat line: only up, and not when it was found on the first load of a map.
 */
bool Boosts_RiseShown(int before, int now, bool firstLoad, float sinceMapStart)
{
	if (before < 0 || now <= before)
	{
		return false;
	}
	return !firstLoad || sinceMapStart > BOOSTS_LOAD_SECONDS;
}

/** The head of the text: "Level 2 (5 boosts)", or "No level yet (0 boosts)". */
void Boosts_LevelLine(int level, int boosts, char[] out, int maxlen)
{
	char name[24] = "No level yet";
	if (level > 0)
	{
		FormatEx(name, sizeof(name), "Level %d", level);
	}
	FormatEx(out, maxlen, "%s (%d boost%s)\n", name, boosts, boosts == 1 ? "" : "s");
}

/** Adds the extra XP line; `left` "" = it is over. */
void Boosts_AddXpLine(const char[] left, char[] text, int maxlen)
{
	if (left[0] == '\0')
	{
		StrCat(text, maxlen, "Extra XP: over until a new boost\n");
		return;
	}
	Format(text, maxlen, "%sExtra XP: %s left\n", text, left);
}

/** Adds the head of the part about the next level, after an empty line: "3 more boosts for Level 3:". */
void Boosts_AddNextLine(int missing, int nextLevel, char[] text, int maxlen)
{
	Format(text, maxlen, "%s\n%d more boost%s for Level %d:\n", text, missing, missing == 1 ? "" : "s", nextLevel);
}

/** Adds one perk. */
void Boosts_AddPerk(const char[] perk, char[] text, int maxlen)
{
	if (perk[0] != '\0')
	{
		Format(text, maxlen, "%s ⤷ %s\n", text, perk);
	}
}
