// titan-economy: pure logic with no game or API state: counter keys, milli-XP,
// the AFK share, boost labels, supercharge tiers and the display formatting.
// Included by titan-economy.sp before globals.sp, and by
// tests/test-titan-economy.sp, which runs these functions inside SourceMod
// (`bun run game:test:sm`). Needs <sourcemod> and <titan/common/number> first.

#define ECON_RARITY_MYTHIC "FFD700"

/* -------------------------------- counters --------------------------------- */

/** Base XP to milli-XP (fractional legacy awards such as 0.325 XP survive). */
int Awards_Milli(float baseXp)
{
	return RoundToCeil(baseXp * 1000.0);
}

/**
 * The hot counter of an XP award: `xp:<reason>`, `xp:<reason>:afk` while idle,
 * `xp:<reason>:afkVictim` for a kill or assist on an AFK human (the victim rule wins).
 */
void Economy_XpCounterKey(const char[] reason, bool idle, char[] key, int maxlen, bool afkVictim = false)
{
	Format(key, maxlen, "xp:%s%s", reason, afkVictim ? ":afkVictim" : (idle ? ":afk" : ""));
}

/** The career stat counter `stat:<key>`. */
void Economy_StatCounterKey(const char[] stat, char[] key, int maxlen)
{
	Format(key, maxlen, "stat:%s", stat);
}

/** Display mirror of AFK_RULES.keepPct (the server decides; pinned by scripts/game/afk.test.ts). */
#define AWARDS_AFK_KEEP_PCT 20

/** Display estimate of a boosted award: the server keeps AWARDS_AFK_KEEP_PCT while the player is AFK. */
int Economy_AfkEstimate(int milli, bool idle)
{
	// Float math: big native awards (faucets) times the percent would overflow 32 bits.
	return idle ? RoundToFloor(float(milli) * float(AWARDS_AFK_KEEP_PCT) / 100.0) : milli;
}

/* --------------------------------- boosts ---------------------------------- */

/** "2X" / "+50％" / "1.25X" label of a bonus ×100. */
void Boosts_Label(int pct, char[] out, int maxlen)
{
	if (pct < 100)
	{
		Format(out, maxlen, "+%d％", pct);
	}
	else if (pct % 100 == 0)
	{
		Format(out, maxlen, "%dX", pct / 100);
	}
	else if (pct % 10 == 0)
	{
		Format(out, maxlen, "%.1fX", float(pct) / 100.0);
	}
	else
	{
		Format(out, maxlen, "%.2fX", float(pct) / 100.0);
	}
}

/** Highest supercharge tier reached after `seconds` on the server (-1 = none). */
int Boosts_TierFor(float seconds, const int[] tierSeconds, int count)
{
	for (int i = count - 1; i >= 0; i--)
	{
		if (seconds >= float(tierSeconds[i]))
		{
			return i;
		}
	}
	return -1;
}

/* --------------------------------- display --------------------------------- */

/** Legacy rarity colors (titan/item/function/rarity.sp). */
void Display_RarityColor(const char[] rarity, char[] out, int maxlen)
{
	if (StrEqual(rarity, "Uncommon"))
	{
		strcopy(out, maxlen, "00AA4C");
	}
	else if (StrEqual(rarity, "Rare"))
	{
		strcopy(out, maxlen, "008EC1");
	}
	else if (StrEqual(rarity, "Epic"))
	{
		strcopy(out, maxlen, "ac00e6");
	}
	else if (StrEqual(rarity, "Legendary"))
	{
		strcopy(out, maxlen, "DB9E1C");
	}
	else if (StrEqual(rarity, "Mythic"))
	{
		strcopy(out, maxlen, ECON_RARITY_MYTHIC);
	}
	else if (StrEqual(rarity, "Exotic"))
	{
		strcopy(out, maxlen, "921B54");
	}
	else if (StrEqual(rarity, "Titanium"))
	{
		strcopy(out, maxlen, "EB4B4B");
	}
	else
	{
		strcopy(out, maxlen, "7E7E7E");
	}
}

/** Milli-XP for display: "0.325" below 1 XP, otherwise grouped "1,234". */
void Display_Xp(int milli, char[] out, int maxlen)
{
	if (milli > 0 && milli < 1000)
	{
		Format(out, maxlen, "%.3f", float(milli) / 1000.0);
		return;
	}
	Titan_FormatNumber(milli / 1000, out, maxlen);
}

/** Legacy FormatProgression: "[cur/span]" inside the current level. */
void Display_Progression(int score, char[] out, int maxlen)
{
	int span;
	int current;
	if (score <= 25000)
	{
		span = 1000;
		current = score - (score / span) * span;
	}
	else
	{
		span = 20000;
		current = score - 25000 - ((score - 25000) / span) * span;
	}
	char cur[24], max[24];
	Titan_FormatNumber(current, cur, sizeof(cur));
	Titan_FormatNumber(span, max, sizeof(max));
	Format(out, maxlen, "[%s/%s]", cur, max);
}
