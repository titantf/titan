// titan-missions: side quest rules (#865, #670) with no game state, ported
// from Renown's sidequest_rules.inc (crit window #1089, no upgrades #1090,
// boss bar #1092; the RED and BLU races #941 are in sidequest-rules-race.sp,
// Revive the Medic #1184, Destroy the nest #1181). Tested alone by
// tests/test-titan-missions-sidequests.sp. Everything here is `stock`: the
// plugin and the test each use their own part.

#include <titan/giant>

#define SQ_KIND_NONE -1
#define SQ_KIND_ESCORT 0
#define SQ_KIND_PROTECT 1
#define SQ_KIND_DEFEND 2
#define SQ_KIND_DESTROY 3
#define SQ_KIND_CAPTURE 4
#define SQ_KIND_EXTRACT 5 // #1084
#define SQ_KIND_LINE 6    // #1085
#define SQ_KIND_CRITS 7   // #1089
#define SQ_KIND_NOUPGRADES 8 // #1090, MvM only
#define SQ_KIND_GIANT 9      // #1086, MvM only
#define SQ_KIND_MONEY 10     // #1087, MvM only
#define SQ_KIND_BUSTER 11    // #1088, MvM only
#define SQ_KIND_MEDIC 12     // #1184
#define SQ_KIND_NEST 13      // #1181, MvM only
#define SQ_KIND_HOTZONE 14   // #941 item 6, RED and BLU race
#define SQ_KIND_CRATE 15     // #941 item 1, RED and BLU race
#define SQ_KIND_WANTED 16    // #941 item 2, kill race: hunt the top fragger
#define SQ_KIND_KING 17      // #941 item 10, kill race: kill the other King first
#define SQ_KIND_WAGER 18     // #941 item 8, kill race: Merasmus' called kill type
#define SQ_KIND_PUMPKIN 19   // #941 item 9, kill race: pumpkin bomb kills
#define SQ_KIND_GOLDRUSH 20  // #941 item 4 and #1186, RED and BLU race
#define SQ_KIND_DUCKS 21     // #941 item 5, RED and BLU race
#define SQ_KIND_HEIST 22     // #941 item 7, RED and BLU race
#define SQ_KIND_CART 23      // #941 item 3, RED and BLU race
#define SQ_KIND_DEFUSE 24    // #1180
#define SQ_KIND_TANK 25      // #1182, MvM only
#define SQ_KIND_SNIPER 26    // #1183, MvM only
#define SQ_KIND_SUPPLY 27    // #1185, never on CTF maps
#define SQ_KIND_LASTSTAND 28 // #1187
#define SQ_KIND_FORT 29      // #1290: the fort, started at setup (replaces the #1142 MvM run)
#define SQ_KIND_TARGET 30 // #1588, kill race: kill the other team's target first
#define SQ_KIND_QUIZ 31 // #1588, first right answer
#define SQ_KIND_TYPEWORD 32 // #1370, quick race
#define SQ_KIND_MATH 33 // #1370, quick race
#define SQ_KIND_MATHLONG 34 // #1370, quick race
#define SQ_KIND_CLASS 35 // #1370, quick race
#define SQ_KIND_TAUNT 36 // #1370, quick race
#define SQ_KIND_BUILD 37 // #1370, quick race
#define SQ_KIND_KILLTYPE 38 // #1370, quick race
#define SQ_KIND_PACK 39 // #1370, quick race
#define SQ_KIND_MEMORY 40 // #1370, quick race
#define SQ_KIND_SEEN 41 // #1370, quick race
#define SQ_KIND_UNSEEN 42 // #1370, quick race
#define SQ_KIND_SENTENCE 43 // #1370, quick race
#define SQ_KIND_REVERSE 44 // #1370, quick race, #180
#define SQ_KIND_SIMON 45 // #1245, #215, both teams together
#define SQ_KIND_COUNT 46

#define SQ_GIANT_FRESH 0.75  // giant hunt: a giant is marked with at least this much of its max health (#1990)

// The crit window's boost (#1089): TF2's crit canteen glow or the Buff Banner's mini-crits.
#define SQ_CRITS_FULL 1
#define SQ_CRITS_MINI 2

stock char g_sSqKindIds[SQ_KIND_COUNT][] = { "escort", "protect", "defend", "destroy", "capture", "extract", "line", "crits", "noupgrades",
	"giant", "money", "buster", "medic", "nest", "hotzone", "crate", "wanted", "king", "wager", "pumpkin",
	"goldrush", "ducks", "heist", "cart", "defuse", "tank", "sniper", "supply", "laststand",
	"fort",
	"target", "quiz", "typeword", "math", "mathlong", "class", "taunt", "build", "killtype", "pack", "memory", "seen", "unseen", "sentence", "reverse", "simon" };
stock char g_sSqKindTitles[SQ_KIND_COUNT][] = { "ESCORT THE CIVILIAN", "PROTECT THE ENGINEERS", "DEFEND THE SPOT", "DESTROY", "CAPTURE AND HOLD",
	"REACH EXTRACTION", "HOLD THE LINE", "CRIT WINDOW", "NO UPGRADES ROUND",
	"GIANT HUNT", "MONEY MAGNET", "STOP THE SENTRY BUSTER", "REVIVE THE MEDIC", "DESTROY THE NEST",
	"HOLD THE HOT ZONE", "CRATE DROP", "WANTED", "KING'S GUARD", "MERASMUS' WAGER", "PUMPKIN HARVEST",
	"GOLD RUSH", "DUCK HUNT", "INTEL HEIST", "CART RACE",
	"DEFUSE THE BOMB", "STOP THE ROGUE TANK", "SNIPER NEST", "SUPPLY RUN", "LAST STAND",
	"DEFEND THE FORT",
	"TARGET ELIMINATION", "QUIZ", "TYPE THE WORD", "QUICK MATHS", "LONG SUM", "CLASS CHANGE", "TAUNT RACE", "BUILD RACE", "TRICK KILL", "GRAB A PACK", "REMEMBER THE ORDER", "SPOT THE WORD", "ODD WORD OUT", "FIND THE SENTENCE", "REVERSE WORD", "TITAN.TF SAYS" };

// The modes each kind fits (#1663).
#include "sidequest-modes.sp"

// Classes by TFClassType, for "Destroy 1 Heavy" and "Destroy 6 Heavies".
stock char g_sSqClassNames[10][] = { "Enemy", "Scout", "Sniper", "Soldier", "Demoman", "Medic", "Heavy", "Pyro", "Spy", "Engineer" };
stock char g_sSqClassPlurals[10][] = { "Enemies", "Scouts", "Snipers", "Soldiers", "Demomen", "Medics", "Heavies", "Pyros", "Spies", "Engineers" };

stock int SideQuest_KindFromId(const char[] id)
{
	for (int kind = 0; kind < SQ_KIND_COUNT; kind++)
	{
		if (g_sSqKindIds[kind][0] != '\0' && StrEqual(id, g_sSqKindIds[kind], false))
		{
			return kind;
		}
	}
	return SQ_KIND_NONE;
}

/** `base`, and `perHuman` more for every human past the first, at least 1, at most `most` (0: no cap). */
stock int SideQuest_ScaledCount(int base, int perHuman, int humans, int most)
{
	int count = base + perHuman * (humans > 1 ? humans - 1 : 0);
	if (most > 0 && count > most)
	{
		count = most;
	}
	return count < 1 ? 1 : count;
}

/**
 * Capture and hold: the hold grows while only the owners stand in the zone,
 * stays while the enemy contests it, and slips back at half speed when empty.
 */
stock float SideQuest_CaptureStep(float held, int owners, int enemies, float elapsed)
{
	if (owners > 0 && enemies == 0)
	{
		held += elapsed;
	}
	else if (owners == 0 && enemies == 0)
	{
		held -= elapsed * 0.5;
	}
	return held < 0.0 ? 0.0 : held;
}

/**
 * Defend: the spot (100 to 0) drops `drain` a second for every enemy standing
 * in it while no owner does, and `idleDrain` a second while nobody guards it.
 * Any owner in the zone stops the drop. At 0 the spot is lost.
 */
stock float SideQuest_DefendStep(float spot, int owners, int enemies, float drain, float idleDrain, float elapsed)
{
	if (owners == 0)
	{
		spot -= enemies > 0 ? drain * float(enemies) * elapsed : idleDrain * elapsed;
	}
	return spot < 0.0 ? 0.0 : spot;
}

/** The class with the most players (index TFClassType), 0 when none has any. */
stock int SideQuest_MostCommonClass(const int counts[10])
{
	int best = 0;
	for (int cls = 1; cls < 10; cls++)
	{
		if (counts[cls] > 0 && (best == 0 || counts[cls] > counts[best]))
		{
			best = cls;
		}
	}
	return best;
}

/** "4:07". */
stock void SideQuest_FormatClock(int seconds, char[] buffer, int maxlen)
{
	if (seconds < 0)
	{
		seconds = 0;
	}
	FormatEx(buffer, maxlen, "%d:%02d", seconds / 60, seconds % 60);
}

/** A random draw starts a side quest when the roll (0 to 99) is under the chance (0 to 100). */
stock bool SideQuest_ChanceHits(int chance, int roll)
{
	return roll < chance;
}

/** TF2 waits for players: no contract starts. On MvM it keeps the flag up in every setup, so there it says nothing. */
stock bool SideQuest_WaitsForPlayers(bool flag, bool mvm)
{
	return flag && !mvm;
}

/**
 * Seconds a run of `kind` lasts at least before its win is announced and sent:
 * the site pays nothing shorter (sideQuestMinSeconds in packages/game-contract,
 * keep both the same). One kill wins the giant hunt and the Sentry Buster (#1990).
 */
stock int SideQuest_LeastSeconds(int kind)
{
	return kind == SQ_KIND_GIANT || kind == SQ_KIND_BUSTER ? 1 : 3;
}

/** May a giant with `health` of `most` be marked? Not one that is nearly dead already (#1990). */
stock bool SideQuest_GiantFresh(int health, int most)
{
	return health > 0 && float(health) >= float(most) * SQ_GIANT_FRESH;
}

/** Percent (0 to 100) of `value` out of `most`. */
stock int SideQuest_Percent(float value, float most)
{
	if (most <= 0.0 || value <= 0.0)
	{
		return 0;
	}
	int percent = RoundToFloor(value * 100.0 / most);
	return percent > 100 ? 100 : percent;
}

/**
 * Is a side quest blocked here? `list` is comma-separated: an entry ending in
 * "_" is a map prefix ("dr_" blocks dr_*), any other entry is a part of the
 * game mode name (`mode`, "servertype|mode id"). Case does not matter.
 */
stock bool SideQuest_IsBlocked(const char[] list, const char[] mode, const char[] map)
{
	char parts[48][32];
	int count = ExplodeString(list, ",", parts, sizeof(parts), sizeof(parts[]));
	for (int i = 0; i < count; i++)
	{
		TrimString(parts[i]);
		int len = strlen(parts[i]);
		if (len == 0)
		{
			continue;
		}
		if (parts[i][len - 1] == '_')
		{
			if (StrContains(map, parts[i], false) == 0)
			{
				return true;
			}
		}
		else if (StrContains(mode, parts[i], false) != -1)
		{
			return true;
		}
	}
	return false;
}

/** The escort walks on only while an owner is near it and it is not at its goal. */
stock bool SideQuest_EscortMoves(int ownersNear, bool atGoal)
{
	return ownersNear > 0 && !atGoal;
}

/** The escort got on: its walk is at least a step shorter than it ever was. A jump on the spot or a walk along a wall is not. */
stock bool SideQuest_EscortGetsOn(float left, float shortest)
{
	return left < shortest - 24.0;
}

/** A kind's own setting (seconds or XP) when above 0, else the global one. */
stock int SideQuest_KindSetting(int own, int global)
{
	return own > 0 ? own : global;
}

/** Extraction: every living human of the team stands in the zone at once (at least one lives). */
stock bool SideQuest_SquadExtracted(int inside, int alive)
{
	return alive > 0 && inside >= alive;
}

/** Hold the line: crossings allowed, `setting` when above 0, else 1 on MvM and 3 elsewhere. */
stock int SideQuest_LineAllowed(int setting, bool mvm)
{
	if (setting > 0)
	{
		return setting;
	}
	return mvm ? 1 : 3;
}

/**
 * Hold the line: did a move cross it from the enemy's side? `fromAcross` and
 * `toAcross` are the distances in front of the line (below 0 on the enemy's
 * side), `fromAlong` and `toAlong` the distances along it from its middle;
 * the line reaches `left` one way and `right` the other.
 */
stock bool SideQuest_LineCrossed(float fromAcross, float toAcross, float fromAlong, float toAlong, float left, float right)
{
	if (fromAcross >= 0.0 || toAcross < 0.0)
	{
		return false;
	}
	float along = fromAlong + (toAlong - fromAlong) * (fromAcross / (fromAcross - toAcross));
	return along <= left && along >= -right;
}

/** Hold the line: -1 when the allowed crossings are used up, 1 when the clock runs out first, else 0. */
stock int SideQuest_LineResult(int crossed, int allowed, bool timeUp)
{
	if (crossed >= allowed)
	{
		return -1;
	}
	return timeUp ? 1 : 0;
}

/** Crit window: kills needed, 3 and one more for every enemy past the first (robots and bots count), 1 to 20. */
stock int SideQuest_CritsKills(int enemies)
{
	return SideQuest_ScaledCount(3, 1, enemies, 20);
}

/** Crit window: the boost for `setting` (titan_sidequests_crits_cond: 1 crits, 2 mini-crits, 0 crits on MvM and mini-crits elsewhere). */
stock int SideQuest_CritsCond(int setting, bool mvm)
{
	if (setting == SQ_CRITS_FULL || setting == SQ_CRITS_MINI)
	{
		return setting;
	}
	return mvm ? SQ_CRITS_FULL : SQ_CRITS_MINI;
}

/** Boss bar (#1092): TF2's byte (0..255) for `health` of `most`, at least 1 while it stands, full when over its max. */
stock int SideQuest_BarByte(int health, int most)
{
	if (health <= 0)
	{
		return 0;
	}
	if (most <= 0 || health >= most)
	{
		return 255;
	}
	int value = RoundToFloor(float(health) * 255.0 / float(most) + 0.5);
	return value < 1 ? 1 : value;
}

/** Boss bar: the objective is at 25% or less and still standing (the low warning, once a quest). */
stock bool SideQuest_BarLow(int health, int most)
{
	return health > 0 && most > 0 && health * 4 <= most;
}

/**
 * Boss bar: may the side quest write it? Not while TF2's own boss (a Tank, a
 * MONOCULUS) is alive, nor while something else shows a value (`current`)
 * that is not the side quest's own last write (`written`).
 */
stock bool SideQuest_BarFree(int current, int written, bool valveBoss)
{
	return !valveBoss && (current == 0 || current == written);
}

/** No upgrades round (#1090): a purchase is credits going down at the upgrade station. Refunds and respecs raise them. */
stock bool SideQuest_IsPurchase(int creditsBefore, int creditsAfter)
{
	return creditsAfter < creditsBefore;
}

/**
 * How far (0 to 100 percent) a robot got on its way: `from` units from its
 * goal at the mark, `now` units now, done at `stop` units (the giant at the
 * hatch, the Sentry Buster at its sentry).
 */
stock int SideQuest_WayPercent(float from, float now, float stop)
{
	return SideQuest_Percent(from - now, from - stop);
}

/**
 * Money magnet (#1087): failed once a pack is lost; at the end (`over`: the
 * clock or the wave) won when at least `least` packs dropped. 1 won, -1
 * failed, 0 still running.
 */
stock int SideQuest_MoneyResult(int dropped, int lost, int least, bool over)
{
	if (lost > 0)
	{
		return -1;
	}
	if (!over)
	{
		return 0;
	}
	return dropped >= least ? 1 : -1;
}

/**
 * Revive the Medic (#1184): 1 won, -1 failed, 0 running. Before the revive it
 * fails when the clock runs out; after it, when the Medic falls again, and it
 * is won when the hold clock runs out with the Medic standing.
 */
stock int SideQuest_MedicResult(bool revived, bool alive, bool timeUp)
{
	if (!revived)
	{
		return timeUp ? -1 : 0;
	}
	if (!alive)
	{
		return -1;
	}
	return timeUp ? 1 : 0;
}

/**
 * Revive the Medic: may the downed Medic come back yet? Only once a teammate
 * stands on the marker or the marker gained health (it starts at 1), so a
 * respawn wave does not revive it for nobody.
 */
stock bool SideQuest_MedicMayRise(int markerHealth, int helpersNear)
{
	return helpersNear > 0 || markerHealth > 1;
}

/** Destroy the nest (#1181): 1 won (the teleporter is gone), -1 failed (the clock ran out), 0 running. */
stock int SideQuest_NestResult(bool teleporterStanding, bool timeUp)
{
	if (!teleporterStanding)
	{
		return 1;
	}
	return timeUp ? -1 : 0;
}

/**
 * Destroy the nest: the health of TF2's own giant of TFClassType `cls`, 0 for
 * a class without a stock giant model (the giant that comes out of the nest).
 */
stock int SideQuest_NestGiantHealth(int cls)
{
	return Titan_GiantHealth(cls);
}

/** TF2's own max health of TFClassType `cls` (the base a health bonus adds to), 125 for none. */
stock int SideQuest_ClassHealth(int cls)
{
	int bases[10] = { 125, 125, 125, 200, 175, 150, 300, 175, 125, 125 };
	return cls >= 0 && cls < 10 ? bases[cls] : 125;
}

/**
 * Destroy the nest: the hidden spot of `count` candidates. The first one no
 * defender can see, else the one farthest from its nearest defender
 * (`nearest`). -1 without candidates.
 */
stock int SideQuest_NestHidden(const bool[] seen, const float[] nearest, int count)
{
	int best = -1;
	for (int i = 0; i < count; i++)
	{
		if (!seen[i])
		{
			return i;
		}
		if (best == -1 || nearest[i] > nearest[best])
		{
			best = i;
		}
	}
	return best;
}
