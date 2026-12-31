// Who is in the round, per game mode (titantf/titan#1747): the one rule every
// contract, challenge, community goal and team mission counts by. titan-law
// asks it before it sends an event (titan-law/round.sp) and answers
// Law_GetSide with it; the API refuses by the same lists
// (apps/server/src/services/game/core/round-codes.ts, compared by
// scripts/game/law-round.test.ts). Pure: no natives, no events.
//
//   normal modes       everybody on RED or BLU, also while dead
//   Freak Fortress, VS Saxton Hale, Deathrun, The Hidden, MvM, Machine
//   Attacks, Attack on Teufort   (set `redround` of the mode's file)
//                      RED plays the round, also while dead. BLU is the other
//                      side: the boss, the activator, the Hidden, the robots.
//                      Where Attack on Teufort has all players on BLU
//                      (titan/common/aot-side.inc), BLU plays it (#3601)
//   Slender Fortress   RED who is not out, no ghost and no proxy
//                      (TitanSlender_InRound, #1732). A proxy is the other
//                      side; who waits on BLU or was caught is out
//   bowl_ maps         BLU plays the round
//   spectators         out, in every mode
//
// Out of the round nothing counts but what is no part of a round (a job handed
// in, a supply chest) and, at the end of a round the player was in, playing it
// and the top damage. The other side counts for a rule that names its team and
// no other. "The last three alive" are three players who are alive and in the
// round.
#if defined _titan_law_round_included
 #endinput
#endif
#define _titan_law_round_included

/** Where a player stands in the round. */
enum LawSide
{
	LawSide_Out = 0,    // waits, spectates or was caught
	LawSide_Round,      // plays the round
	LawSide_Other       // the boss, a robot or a proxy
};

/** Who plays the round in the running game mode. */
enum LawRoundKind
{
	LawRound_Both = 0,
	LawRound_Red,
	LawRound_Blue,
	LawRound_Slender
};

/** Codes that are no part of a round: they count wherever the player is ("*" = any ending). */
stock char g_sLawNoRound[][] = { "internal_*", "xp", "gem", "take_job", "finish_job*", "complete_quest", "claim_bounty", "place_bounty", "spend_credits", "supply_*", "newyear_show", "open_inventory", "contribute_teammision", "score_teammision", "win_teammission", "win_trivia", "tribute_rick" };

/** Codes of a round's end: they also count for a player who was in that round and is out now. */
stock char g_sLawRoundEnd[][] = { "play_round", "play_wave", "top_damage*" };

/** Codes the other side has without a rule that names its team (never in Slender Fortress). */
stock char g_sLawOtherSide[][] = { "play_time", "play_active", "play_round", "play_wave", "ff2_*" };

/** Is `code` this entry of a list above? */
stock bool Law_CodeIs(const char[] entry, const char[] code)
{
	int last = strlen(entry) - 1;
	return entry[last] == '*' ? strncmp(code, entry, last) == 0 : StrEqual(code, entry);
}

stock bool Law_IsRoundCode(const char[] code)
{
	for (int i = 0; i < sizeof(g_sLawNoRound); i++)
	{
		if (Law_CodeIs(g_sLawNoRound[i], code))
		{
			return false;
		}
	}
	return true;
}

stock bool Law_IsRoundEndCode(const char[] code)
{
	for (int i = 0; i < sizeof(g_sLawRoundEnd); i++)
	{
		if (Law_CodeIs(g_sLawRoundEnd[i], code))
		{
			return true;
		}
	}
	return false;
}

stock bool Law_IsOtherSideCode(const char[] code)
{
	for (int i = 0; i < sizeof(g_sLawOtherSide); i++)
	{
		if (Law_CodeIs(g_sLawOtherSide[i], code))
		{
			return true;
		}
	}
	return false;
}

/**
 * The kind of the running mode. `singleTeam` is the one team humans play on by server type and map, else -1.
 * `humansOnBlu`: Attack on Teufort has all humans on BLU, whatever the mode's file and the server type say.
 */
stock LawRoundKind Law_KindFor(bool slender, bool redRound, int singleTeam, bool humansOnBlu = false)
{
	if (slender)
	{
		return LawRound_Slender;
	}
	if (humansOnBlu)
	{
		return LawRound_Blue;
	}
	if (redRound || singleTeam == 2)
	{
		return LawRound_Red;
	}
	return singleTeam == 3 ? LawRound_Blue : LawRound_Both;
}

/** The side of a player on `team`. The last two are read in Slender Fortress only. */
stock LawSide Law_SideFor(LawRoundKind kind, int team, bool slenderRound = false, bool slenderProxy = false)
{
	if (team != 2 && team != 3)
	{
		return LawSide_Out;
	}
	switch (kind)
	{
		case LawRound_Red: return team == 2 ? LawSide_Round : LawSide_Other;
		case LawRound_Blue: return team == 3 ? LawSide_Round : LawSide_Other;
		case LawRound_Slender:
		{
			if (slenderRound)
			{
				return LawSide_Round;
			}
			return slenderProxy ? LawSide_Other : LawSide_Out;
		}
	}
	return LawSide_Round;
}

/** The side a player on `side` counts on for one event. `wasInRound`: they played this round before. */
stock LawSide Law_EventSide(LawRoundKind kind, LawSide side, const char[] code, bool wasInRound)
{
	if (side == LawSide_Round || !Law_IsRoundCode(code) || (wasInRound && Law_IsRoundEndCode(code)))
	{
		return LawSide_Round;
	}
	if (side == LawSide_Other && kind != LawRound_Slender && Law_IsOtherSideCode(code))
	{
		return LawSide_Round;
	}
	return side;
}

/** Does a rule on teams `teamMask` (bits 1 << team, 0 = none named) count for a player on `side` and `team`? */
stock bool Law_SideCounts(LawSide side, int teamMask, int team)
{
	return side == LawSide_Round || (side == LawSide_Other && teamMask == (1 << team));
}

/**
 * Does an event against this enemy count for nothing, as nobody plays them
 * (#1417)? `autoplay`: the server plays for them; `afk`: they stand still. What an
 * AFK Engineer built still fights, so their buildings count.
 */
stock bool Law_IsUnplayed(const char[] code, bool autoplay, bool afk)
{
	return autoplay || (afk && !Law_CodeIs("destroy_building*", code) && !StrEqual(code, "sap_building"));
}

/** RED for BLU and BLU for RED; any other team is itself. */
stock int Law_OtherTeam(int team)
{
	return team == 2 || team == 3 ? 5 - team : team;
}

/** Is a player one of "the last N alive"? */
stock bool Law_StillIn(LawSide side, bool alive)
{
	return alive && side != LawSide_Out;
}
