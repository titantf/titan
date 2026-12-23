// The level people see (#675, #777): counted since the last rebirth, with the
// R mark of a player who has one ("R3 · 12"), as on the website. Every titan
// plugin writes a level through these stocks, so the XP message, the HUDs, the
// chat and the menus show the same text. A player without a rebirth sees the
// bare number, exactly as before.
//
// Snapshot section `profile` (packages/game-contract/src/foundation.ts):
//   profile.level                  the shown level (hot)
//   profile.score                  lifetime XP (hot)
//   profile.rebirth.count          rebirths, 0 = none and no mark
//   profile.rebirth.spentXp        the part of the score that no longer counts
//                                  for the shown level
//   profile.rebirth.boost          career XP multiplier, 1 = none
//   profile.rebirth.lifetimeLevel  level of all XP ever earned
// Unlocks and every other gate go by the lifetime level, never the shown one.
//
// The season level (#914) follows the level: "R3 · 12 · Season Lvl 7", in chat
// in the metal of the website's season level badge. Snapshot section `season`
// (packages/game-contract/src/domains/economy.ts), hot on every XP grant:
//   season.level   season level, 1 at 0 season XP
//   season.xp      season XP; 0 = no season level yet, nothing shown
//   season.endsAt  end of the season (unix seconds); none shown after it
//   season.past    season XP in a season before this one (#1323); without
//                  one the season level only repeats the career level, so
//                  none is shown (contracts season-level.ts, same rule)
#if defined _titan_level_included
 #endinput
#endif
#define _titan_level_included

#include <titan/common/number>

/** Room for a level text with its marks ("R12 · 1,234 · Season Lvl 1,234", colour codes included). */
#define TITAN_LEVEL_TEXT 96

/** Room for a rebirth name ("Rebirth XXXVIII"). */
#define TITAN_REBIRTH_NAME 32

/**
 * Display mirror of REBIRTH_RULES (packages/contracts/src/rebirth.ts): the
 * shown level the next rebirth needs and the career XP multiplier (x100) it
 * gives, for rebirth 1, 2, 3, 4, then 5 and every one after it. The API
 * decides; this only fills the !rebirth panel.
 */
stock const int TITAN_REBIRTH_LEVELS[5] = { 150, 225, 300, 375, 450 };
stock const int TITAN_REBIRTH_BOOST_PCT[5] = { 150, 200, 250, 300, 300 };

/** Rule index (0..4) of the `number`th rebirth (1 is the first). */
stock int TitanLevel_RuleIndex(int number)
{
	if (number < 1)
	{
		number = 1;
	}
	return number > sizeof(TITAN_REBIRTH_LEVELS) ? sizeof(TITAN_REBIRTH_LEVELS) - 1 : number - 1;
}

/** Legacy curve (apps/server/src/services/core/level.ts calculateLevel): level of `xp`. */
stock int TitanLevel_FromXp(int xp)
{
	if (xp <= 25000)
	{
		int level = xp / 1000;
		return level < 1 ? 1 : level;
	}
	return 25 + (xp - 25000) / 20000;
}

/** XP that counts for the shown level: lifetime XP less what the rebirths used. */
stock int TitanLevel_ShownXp(int score, int spentXp)
{
	int xp = score - spentXp;
	return xp < 0 ? 0 : xp;
}

/** "[450/1,000]": XP inside the current level of `xp`, on the TitanLevel_FromXp curve. */
stock void TitanLevel_FormatProgress(int xp, char[] out, int maxlen)
{
	int span = xp <= 25000 ? 1000 : 20000;
	int current = xp <= 25000 ? xp % span : (xp - 25000) % span;
	char cur[24], max[24];
	Titan_FormatNumber(current, cur, sizeof(cur));
	Titan_FormatNumber(span, max, sizeof(max));
	Format(out, maxlen, "[%s/%s]", cur, max);
}

/** Colour (hex, no "#") of the R mark for `rebirths`, the colours of the rebirth badge (#774). */
stock void TitanLevel_RebirthColor(int rebirths, char[] out, int maxlen)
{
	if (rebirths >= 10)
	{
		strcopy(out, maxlen, "FF8C1A");
	}
	else if (rebirths >= 5)
	{
		strcopy(out, maxlen, "E4AE39");
	}
	else
	{
		switch (rebirths)
		{
			case 1: strcopy(out, maxlen, "4B69FF");
			case 2: strcopy(out, maxlen, "8847FF");
			case 3: strcopy(out, maxlen, "D32CE6");
			case 4: strcopy(out, maxlen, "EB4B4B");
			default: strcopy(out, maxlen, "B0C3D9");
		}
	}
}

/** Roman numeral of 1..3999 ("III"); other numbers stay digits. */
stock void TitanLevel_Numeral(int value, char[] out, int maxlen)
{
	if (value < 1 || value > 3999)
	{
		IntToString(value, out, maxlen);
		return;
	}
	static const int values[13] = { 1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1 };
	static const char symbols[13][3] = { "M", "CM", "D", "CD", "C", "XC", "L", "XL", "X", "IX", "V", "IV", "I" };
	out[0] = 0;
	for (int i = 0; i < sizeof(values); i++)
	{
		while (value >= values[i])
		{
			StrCat(out, maxlen, symbols[i]);
			value -= values[i];
		}
	}
}

/** "R3", or "" for a player without a rebirth. */
stock void TitanLevel_RebirthMark(int rebirths, char[] out, int maxlen)
{
	if (rebirths > 0)
	{
		Format(out, maxlen, "R%d", rebirths);
	}
	else
	{
		out[0] = 0;
	}
}

/** "Rebirth III". */
stock void TitanLevel_RebirthName(int rebirths, char[] out, int maxlen)
{
	char numeral[16];
	TitanLevel_Numeral(rebirths, numeral, sizeof(numeral));
	Format(out, maxlen, "Rebirth %s", numeral);
}

/**
 * Metal colour (hex, no "#") of a season level, the face colours of the
 * website's season level badge (packages/site season-look.ts LEVEL_TIERS,
 * apps/web/src/seasons.css `.level-badge[data-tier]`): Tin, Bronze from 5,
 * Silver from 15, Gold from 30, Australium (its gradient's first stop) from 50.
 */
stock void TitanLevel_SeasonColor(int season, char[] out, int maxlen)
{
	if (season >= 50)
	{
		strcopy(out, maxlen, "FFB857");
	}
	else if (season >= 30)
	{
		strcopy(out, maxlen, "F3C14B");
	}
	else if (season >= 15)
	{
		strcopy(out, maxlen, "CFD7DE");
	}
	else if (season >= 5)
	{
		strcopy(out, maxlen, "C47B3F");
	}
	else
	{
		strcopy(out, maxlen, "A7B0B7");
	}
}

/** True for a season level that starts a new metal or a prestige star (5, 15, 30, 50, 100, 150, ...). */
stock bool TitanLevel_SeasonMilestone(int season)
{
	return season == 5 || season == 15 || season == 30 || (season >= 50 && season % 50 == 0);
}

/** "Season Lvl 7" (grouped), or "" for no season level (0). */
stock void TitanLevel_SeasonText(int season, char[] out, int maxlen)
{
	out[0] = 0;
	if (season > 0)
	{
		char number[16];
		Titan_FormatNumber(season, number, sizeof(number));
		Format(out, maxlen, "Season Lvl %s", number);
	}
}

/**
 * Plain level text for HUDs, hints and menus: "12" without a rebirth, "R3 · 12"
 * with one, then " · Season Lvl 7" for a `season` level (0 = none). `number` is
 * the level as the caller already writes it ("1,234", "1.2K", "12").
 */
stock void TitanLevel_Join(const char[] number, int rebirths, char[] out, int maxlen, int season = 0)
{
	if (rebirths > 0)
	{
		Format(out, maxlen, "R%d · %s", rebirths, number);
	}
	else
	{
		strcopy(out, maxlen, number);
	}
	if (season > 0)
	{
		char text[32];
		TitanLevel_SeasonText(season, text, sizeof(text));
		Format(out, maxlen, "%s · %s", out, text);
	}
}

/**
 * Chat level text: the R mark in its rebirth colour, then `color` (hex, no
 * "#") again for " · 12"; a `season` level follows in its metal, and the text
 * ends in `color` again. Without a rebirth or a season level only the number,
 * so the line keeps its colours exactly as before.
 */
stock void TitanLevel_JoinChat(const char[] number, int rebirths, const char[] color, char[] out, int maxlen, int season = 0)
{
	if (rebirths > 0)
	{
		char mark[8];
		TitanLevel_RebirthColor(rebirths, mark, sizeof(mark));
		Format(out, maxlen, "\x07%sR%d\x07%s · %s", mark, rebirths, color, number);
	}
	else
	{
		strcopy(out, maxlen, number);
	}
	if (season > 0)
	{
		char metal[8], text[32];
		TitanLevel_SeasonColor(season, metal, sizeof(metal));
		TitanLevel_SeasonText(season, text, sizeof(text));
		Format(out, maxlen, "%s · \x07%s%s\x07%s", out, metal, text, color);
	}
}

/** TitanLevel_Join of a level: grouped ("1,234") unless `grouped` is false ("1234"). */
stock void TitanLevel_Format(int level, int rebirths, char[] out, int maxlen, bool grouped = true, int season = 0)
{
	char number[16];
	if (grouped)
	{
		Titan_FormatNumber(level, number, sizeof(number));
	}
	else
	{
		IntToString(level, number, sizeof(number));
	}
	TitanLevel_Join(number, rebirths, out, maxlen, season);
}

/** TitanLevel_JoinChat of a level: grouped ("1,234") unless `grouped` is false ("1234"). */
stock void TitanLevel_FormatChat(int level, int rebirths, const char[] color, char[] out, int maxlen, bool grouped = true, int season = 0)
{
	char number[16];
	if (grouped)
	{
		Titan_FormatNumber(level, number, sizeof(number));
	}
	else
	{
		IntToString(level, number, sizeof(number));
	}
	TitanLevel_JoinChat(number, rebirths, color, out, maxlen, season);
}

#if defined _titan_api_included
/**
 * Rebirth values of a loaded player from the snapshot (call on load or a
 * section update, never on a HUD tick). Missing values read as no rebirth.
 * `boostPct` is the career XP multiplier x100 (100 = none, 150 = 1.5x).
 */
stock void TitanLevel_ReadRebirth(int client, int &rebirths, int &spentXp, int &boostPct)
{
	rebirths = 0;
	spentXp = 0;
	boostPct = 100;
	int value;
	if (TitanAPI_GetInt(client, "profile.rebirth.count", value) && value > 0)
	{
		rebirths = value;
	}
	if (TitanAPI_GetInt(client, "profile.rebirth.spentXp", value) && value > 0)
	{
		spentXp = value;
	}
	float boost;
	if (TitanAPI_GetFloat(client, "profile.rebirth.boost", boost) && boost > 1.0)
	{
		boostPct = RoundFloat(boost * 100.0);
	}
}

/**
 * Season level of a loaded player from the snapshot (call on load or a
 * section update, never on a HUD tick): 0 without one, that is before the
 * first season XP of the current season, after its end or with no season.
 * Also 0 without a past season (#1323): nobody played a season before
 * Season 1, so until then the season level only repeats the career level
 * and the chat tag, HUDs and lines show the career level alone.
 */
stock int TitanLevel_ReadSeason(int client)
{
	int xp, level, endsAt;
	bool past;
	if (!TitanAPI_GetBool(client, "season.past", past) || !past)
	{
		return 0;
	}
	if (!TitanAPI_GetInt(client, "season.xp", xp) || xp <= 0
		|| !TitanAPI_GetInt(client, "season.level", level) || level < 1)
	{
		return 0;
	}
	if (TitanAPI_GetInt(client, "season.endsAt", endsAt) && endsAt > 0 && GetTime() >= endsAt)
	{
		return 0;
	}
	return level;
}
#endif
