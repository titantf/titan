// titan-economy: pure logic with no game or API state: counter keys, milli-XP,
// boost labels, supercharge tiers and the display formatting.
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
 * The hot counter of an XP award: `xp:<reason>`, or `xp:<reason>:afkVictim`
 * for a kill or assist on an AFK human (the server grants 0). An AFK earner
 * earns in full (#799), so there is no earner modifier.
 */
void Economy_XpCounterKey(const char[] reason, char[] key, int maxlen, bool afkVictim = false)
{
	Format(key, maxlen, "xp:%s%s", reason, afkVictim ? ":afkVictim" : "");
}

/**
 * What the XP hint calls the reasons that other plugins send through
 * TitanEconomy_AwardXP. A new reason needs a line here
 * (scripts/game/xp-reason-labels.test.ts finds the ones without).
 */
static const char g_sReasonLabels[][][] =
{
	{ "endgameItem", "Collected End Game Item" },
	{ "escaped", "Escaped" },
	{ "giantAssist", "Special Robot: Assist" },
	{ "giantKill", "Special Robot Destroyed" },
	{ "oddity", "Oddity Collected" },
	{ "pageCollected", "Page Collected" },
	{ "partyItem", "Party Item" },
	{ "revive", "Revived Teammate" },
	{ "tribute", "Paid Tribute" }
};

/** The hint label of such a reason; one without a label is a plain "Bonus", never its internal name. */
void Economy_ReasonLabel(const char[] reason, char[] label, int maxlen)
{
	for (int i = 0; i < sizeof(g_sReasonLabels); i++)
	{
		if (StrEqual(reason, g_sReasonLabels[i][0]))
		{
			strcopy(label, maxlen, g_sReasonLabels[i][1]);
			return;
		}
	}
	strcopy(label, maxlen, "Bonus");
}

/* ------------------------- the day's mission XP (#2943) ------------------------- */

/**
 * The part of a mission's base milli-XP that the server pays: `left` is what is
 * left of the day's limit, good until `resetsAt` (unix seconds). All of it when
 * the server sent no limit (`resetsAt` 0) or a new day began.
 */
int Economy_MissionXpPaid(int baseMilli, int left, int resetsAt, int now)
{
	if (resetsAt <= 0 || now >= resetsAt || left >= baseMilli)
	{
		return baseMilli;
	}
	return left > 0 ? left : 0;
}

/** What the XP hint says after the total of a mission that was not paid in full, else "". */
void Economy_MissionXpNote(int baseMilli, int paidMilli, char[] note, int maxlen)
{
	if (paidMilli >= baseMilli)
	{
		note[0] = '\0';
		return;
	}
	strcopy(note, maxlen, paidMilli > 0 ? " (last mission XP for today)" : " (today's mission XP is used up)");
}

/* ------------------------------- a won round -------------------------------- */

/**
 * Nobody was there to beat, so the win pays nothing: the losing team is empty. Not in a zombie
 * mode (#3816): there the last human changes to the zombies' team before the round is won. One
 * player alone on the winning team infected nobody.
 */
bool Economy_NobodyBeaten(int losers, int winners, bool zombieMode)
{
	return losers == 0 && !(zombieMode && winners > 1);
}

/** The career stat counter `stat:<key>`. */
void Economy_StatCounterKey(const char[] stat, char[] key, int maxlen)
{
	Format(key, maxlen, "stat:%s", stat);
}

/** The career amount counter `amount:<key>` (damage, healing: the delta is the whole amount). */
void Economy_AmountCounterKey(const char[] stat, char[] key, int maxlen)
{
	Format(key, maxlen, "amount:%s", stat);
}

/**
 * Display estimate of the rebirth boost on top of an award of `milli`: the
 * server multiplies career XP by `pct` / 100 after every other boost. Returns
 * only the extra part (0 without a rebirth).
 */
int Economy_RebirthEstimate(int milli, int pct)
{
	if (milli <= 0 || pct <= 100)
	{
		return 0;
	}
	// Float math: big native awards (faucets) times the percent would overflow 32 bits.
	return RoundToFloor(float(milli) * float(pct - 100) / 100.0);
}

/* ---------------------------- rebirths (#4587) ----------------------------- */

// Display mirror of REBIRTH_BADGES in packages/contracts/src/rebirth.ts.
stock const int TITAN_REBIRTH_BADGES[8] = { 1, 2, 3, 4, 5, 10, 25, 50 };

/**
 * How many rebirths `xp` (since the last one) pays for after `rebirths` done
 * ones, at most `times` (0: no limit). `left` is the XP that stays. Mirror of
 * planRebirth (packages/contracts/src/rebirth-plan.ts): the API decides, this
 * only fills the !rebirth panel.
 */
int Rebirth_Plan(int rebirths, int xp, int times, int &left)
{
	int done = 0;
	left = xp;
	while (times < 1 || done < times)
	{
		int level = TITAN_REBIRTH_LEVELS[TitanLevel_RuleIndex(rebirths + done + 1)];
		if (TitanLevel_FromXp(left) < level)
		{
			break;
		}
		left -= TitanLevel_XpOf(level);
		done++;
	}
	return done;
}

/** "R1, R2": the badges that going from `from` to `to` rebirths earns; empty without one. */
void Rebirth_NewBadges(int from, int to, char[] out, int maxlen)
{
	out[0] = '\0';
	for (int i = 0; i < sizeof(TITAN_REBIRTH_BADGES); i++)
	{
		if (TITAN_REBIRTH_BADGES[i] > from && TITAN_REBIRTH_BADGES[i] <= to)
		{
			Format(out, maxlen, "%s%sR%d", out, out[0] == '\0' ? "" : ", ", TITAN_REBIRTH_BADGES[i]);
		}
	}
}

/* --------------------------- multi-kills (#348) ---------------------------- */

/** Most seconds between two kills of one multi-kill. */
#define MULTIKILL_WINDOW 4.0
/** A quad kill is the highest. */
#define MULTIKILL_MAX 4

/** A player's running multi-kill: who died (user ids) and when the last one did. */
enum struct MultiKill
{
	int count;
	float lastAt;
	int victims[MULTIKILL_MAX];
}

/**
 * Counts a kill at `now` and returns how many players the multi-kill holds, 0
 * when this kill adds nothing: the same victim again, or more after a quad kill
 * (a new one starts when the window has run out). Those do not keep it running.
 */
int MultiKill_Add(MultiKill streak, int victim, float now)
{
	if (now < streak.lastAt || now - streak.lastAt > MULTIKILL_WINDOW)
	{
		streak.count = 0;
	}
	if (streak.count >= MULTIKILL_MAX)
	{
		return 0;
	}
	for (int i = 0; i < streak.count; i++)
	{
		if (streak.victims[i] == victim)
		{
			return 0;
		}
	}
	streak.victims[streak.count] = victim;
	streak.count++;
	streak.lastAt = now;
	return streak.count;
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

/** Time left cut to whole hours (from a day on) or whole minutes, so it reads "6d 23h", "5h 12m" or "12m". */
int Boosts_RoundLeft(int seconds)
{
	if (seconds >= 86400)
	{
		return seconds - seconds % 3600;
	}
	return seconds >= 60 ? seconds - seconds % 60 : seconds;
}

/** Highest supercharge tier reached after `seconds` of play (-1 = none). */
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

/* ------------------------------ MvM boost (#140) ---------------------------- */
// Mirrors apps/server/src/services/game/economy/mvm-boost.ts (the server
// applies the real boost per award; this is the display estimate).

#define MVM_BOOST_BASE_PCT 100
#define MVM_BOOST_FULL_PCT 300
#define MVM_BOOST_MIN_SLOTS 6
#define MVM_BOOST_MAX_SLOTS 10
#define MVM_BOOST_STEP_PCT 10

/** Defender slots the MvM fill is measured against: the visible slots clamped to 6..10 (unknown = 10). */
int Boosts_MvMSlots(int visibleSlots)
{
	if (visibleSlots <= 0 || visibleSlots > MVM_BOOST_MAX_SLOTS)
	{
		return MVM_BOOST_MAX_SLOTS;
	}
	return visibleSlots < MVM_BOOST_MIN_SLOTS ? MVM_BOOST_MIN_SLOTS : visibleSlots;
}

/** MvM boost ×100: +100 up to half the slots, then 10-point steps to +300 when every slot holds a human. */
int Boosts_MvMPct(int defenders, int visibleSlots)
{
	int slots = Boosts_MvMSlots(visibleSlots);
	if (defenders >= slots)
	{
		return MVM_BOOST_FULL_PCT;
	}
	int half = slots / 2;
	int above = defenders > half ? defenders - half : 0;
	int steps = (MVM_BOOST_FULL_PCT - MVM_BOOST_BASE_PCT) * above / ((slots - half) * MVM_BOOST_STEP_PCT);
	return MVM_BOOST_BASE_PCT + steps * MVM_BOOST_STEP_PCT;
}

/* --------------------------- breakthroughs (#150) -------------------------- */
// The ids and the default goals of BREAKTHROUGHS in
// packages/game-contract/src/domains/economy/breakthroughs.ts; the bootstrap
// `boosts.breakthroughs` replaces the goals (breakthroughs.sp).

enum
{
	Breakthrough_LastSurvivor = 0,
	Breakthrough_GalacticDestroyer,
	Breakthrough_Mastermind,
	Breakthrough_MasterOfPrecision,
	Breakthrough_PhantomSiege,
	Breakthrough_Count
}

char g_sBreakthroughIds[Breakthrough_Count][] = { "lastSurvivor", "galacticDestroyer", "mastermind", "masterOfPrecision", "phantomSiege" };
/** Active seconds, kills, assists, damage, rounds won in a row. */
int g_iBreakthroughGoals[Breakthrough_Count] = { 1800, 10, 5, 3000, 3 };
/** The same in Mann vs. Machine (robots, waves). */
int g_iBreakthroughMvmGoals[Breakthrough_Count] = { 1800, 100, 50, 30000, 3 };

/** The breakthrough with this id, -1 for one this plugin does not know. */
int Breakthroughs_Find(const char[] id)
{
	for (int i = 0; i < Breakthrough_Count; i++)
	{
		if (StrEqual(id, g_sBreakthroughIds[i]))
		{
			return i;
		}
	}
	return -1;
}

/** What the player did for it: "10 kills in one life", "3 waves won in a row". */
void Breakthroughs_Describe(int streak, int goal, bool mvm, char[] out, int maxlen)
{
	char amount[16];
	Titan_FormatNumber(streak == Breakthrough_LastSurvivor ? goal / 60 : goal, amount, sizeof(amount));
	switch (streak)
	{
		case Breakthrough_LastSurvivor:
		{
			Format(out, maxlen, "%s minutes on the server", amount);
		}
		case Breakthrough_GalacticDestroyer:
		{
			Format(out, maxlen, "%s kills in one life", amount);
		}
		case Breakthrough_Mastermind:
		{
			Format(out, maxlen, "%s assists in one life", amount);
		}
		case Breakthrough_MasterOfPrecision:
		{
			Format(out, maxlen, "%s damage in one life", amount);
		}
		default:
		{
			Format(out, maxlen, "%s %s won in a row", amount, mvm ? "waves" : "rounds");
		}
	}
}

/* --------------------------------- display --------------------------------- */

/**
 * Rarity colours, every quality (ITEM_QUALITIES / QUALITY_RGB of
 * @hype/contracts/items, pinned by apps/server/src/quality-lists.test.ts).
 * Case sensitive; anything else is Common grey.
 */
void Display_RarityColor(const char[] rarity, char[] out, int maxlen)
{
	static const char names[][] = { "Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythic", "Holy", "Divine", "Grand", "Sacred", "Exotic", "Corrupted", "Lost", "Iconic", "Titanium" };
	static const char colors[][] = { "7E7E7E", "00AA4C", "008EC1", "AC00E6", "DB9E1C", "FFD700", "1AA691", "6C70E8", "E66E32", "C887EC", "921B54", "7A1515", "0BB2D4", "FF4F9A", "EB4B4B" };
	for (int i = 0; i < sizeof(names); i++)
	{
		if (StrEqual(rarity, names[i]))
		{
			strcopy(out, maxlen, colors[i]);
			return;
		}
	}
	strcopy(out, maxlen, "7E7E7E");
}

/** Milli-XP for display: "0.325" below 1 XP, otherwise grouped "1,234". */
void Display_Xp(int milli, char[] out, int maxlen)
{
	if (milli > 0 && milli < 1000)
	{
		// Integer digits: float(325) / 1000.0 printed "0.324" (32-bit float), so no float here.
		Format(out, maxlen, "0.%03d", milli);
		return;
	}
	Titan_FormatNumber(milli / 1000, out, maxlen);
}

/** Legacy FormatProgression: "[cur/span]" inside the current level. */
void Display_Progression(int score, char[] out, int maxlen)
{
	TitanLevel_FormatProgress(score, out, maxlen);
}
