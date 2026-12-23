// titan-missions: side quest races (#941, batch 2). A race kind goes to RED
// and BLU at once and each team keeps its own score (g_flSqRaceScore). The
// winning team's contributors are paid; a tie or no score fails, with no
// reward. Kinds: hotzone (sidequest-hotzone.sp), crate (sidequest-crate.sp),
// goldrush, ducks, heist and cart (sidequest-goldrush.sp, -ducks.sp,
// -heist.sp, -cart.sp, shared parts in sidequest-pickups.sp). Kill races
// (sidequest-kills.sp) share Allowed, Decide, Score and End. Races run only with two teams and humans on both,
// never on MvM or other one-team modes, nor where titan_sidequests_blocked
// lists the map or mode (also for sm_sidequest). g_iSqTeam is set to the
// winner when the race is won, so the payout and the end line need no
// special case.

/** May a race start now? False and `why` when not. */
bool SideQuestRace_Allowed(char[] why, int maxlen)
{
	if (QL_SingleTeam() != -1)
	{
		strcopy(why, maxlen, "a race needs two teams (not on MvM or one-team modes)");
		return false;
	}
	if (SideQuest_MapBlocked())
	{
		strcopy(why, maxlen, "team contracts are blocked on this map or mode");
		return false;
	}
	if (SideQuest_CountTeam(view_as<int>(TFTeam_Red)) == 0 || SideQuest_CountTeam(view_as<int>(TFTeam_Blue)) == 0)
	{
		strcopy(why, maxlen, "a race needs players on both teams");
		return false;
	}
	return true;
}

/** The race kinds that could start now (one bit a kind). */
int SideQuestRace_Feasible()
{
	char why[8];
	return SideQuestRace_Allowed(why, sizeof(why))
		? (1 << SQ_KIND_HOTZONE) | (1 << SQ_KIND_CRATE) | (1 << SQ_KIND_GOLDRUSH) | (1 << SQ_KIND_DUCKS) | (1 << SQ_KIND_HEIST) | (1 << SQ_KIND_CART)
		: 0;
}

bool SideQuestRace_Setup(char[] why, int maxlen)
{
	g_flSqRaceScore[SQ_TEAM_RED] = 0.0;
	g_flSqRaceScore[SQ_TEAM_BLU] = 0.0;
	if (!SideQuestRace_Allowed(why, maxlen))
	{
		return false;
	}
	switch (g_iSqKind)
	{
		case SQ_KIND_CRATE:
		{
			return SideQuestCrate_Setup(why, maxlen);
		}
		case SQ_KIND_GOLDRUSH:
		{
			return SideQuestGoldrush_Setup(why, maxlen);
		}
		case SQ_KIND_DUCKS:
		{
			return SideQuestDucks_Setup(why, maxlen);
		}
		case SQ_KIND_HEIST:
		{
			return SideQuestHeist_Setup(why, maxlen);
		}
		case SQ_KIND_CART:
		{
			return SideQuestCart_Setup(why, maxlen);
		}
	}
	return SideQuestHotzone_Setup(why, maxlen);
}

int SideQuestRace_Tick(bool timeUp, char[] status, int maxlen, char[] why, int whyLen)
{
	switch (g_iSqKind)
	{
		case SQ_KIND_CRATE:
		{
			return SideQuestCrate_Tick(timeUp, status, maxlen, why, whyLen);
		}
		case SQ_KIND_GOLDRUSH:
		{
			return SideQuestGoldrush_Tick(timeUp, status, maxlen, why, whyLen);
		}
		case SQ_KIND_DUCKS:
		{
			return SideQuestDucks_Tick(timeUp, status, maxlen, why, whyLen);
		}
		case SQ_KIND_HEIST:
		{
			return SideQuestHeist_Tick(timeUp, status, maxlen, why, whyLen);
		}
		case SQ_KIND_CART:
		{
			return SideQuestCart_Tick(timeUp, status, maxlen, why, whyLen);
		}
	}
	return SideQuestHotzone_Tick(timeUp, status, maxlen, why, whyLen);
}

/**
 * Both scores now: "RED 12 s / BLU 7 s", "RED 5 / BLU 3" (pickups), "RED 40
 * percent / BLU 0 percent" (cart) or the kill race's own line ("RED 3 / BLU 1 headshots").
 */
void SideQuestRace_Score(char[] out, int maxlen)
{
	if (SideQuest_IsKillRace(g_iSqKind))
	{
		SideQuestKills_Score(out, maxlen);
		return;
	}
	SideQuest_RaceScoreTextAs(g_flSqRaceScore[SQ_TEAM_RED], g_flSqRaceScore[SQ_TEAM_BLU], SideQuest_RaceScoreUnit(g_iSqKind), out, maxlen);
}

/** The status line: both scores, then who holds the zone or that it is contested. */
void SideQuestRace_Status(int red, int blu, const char[] extra, char[] status, int maxlen)
{
	char score[40];
	char label[8];
	SideQuestRace_Score(score, sizeof(score));
	int holder = SideQuest_RaceHolder(red, blu);
	if (holder != 0)
	{
		SideQuest_TeamLabel(holder, label, sizeof(label));
		FormatEx(status, maxlen, "%s%s, %s holds it", score, extra, label);
	}
	else
	{
		FormatEx(status, maxlen, "%s%s%s", score, extra, red > 0 && blu > 0 ? ", contested" : "");
	}
}

/**
 * The end of a race: `winner` (a team) becomes g_iSqTeam and the race is won
 * (1). With no winner it fails (-1) and `why` says it was a tie or that
 * nobody scored, with both scores.
 */
int SideQuestRace_Decide(int winner, char[] why, int whyLen)
{
	if (winner != 0)
	{
		g_iSqTeam = winner;
		return 1;
	}
	char score[40];
	SideQuestRace_Score(score, sizeof(score));
	if (g_flSqRaceScore[SQ_TEAM_RED] < 1.0 && g_flSqRaceScore[SQ_TEAM_BLU] < 1.0)
	{
		strcopy(why, whyLen, "no team scored");
	}
	else
	{
		FormatEx(why, whyLen, "it ended in a tie, %s", score);
	}
	return -1;
}

/** The marker over the zone with both scores, refreshed every 2 s. */
void SideQuestRace_Markers()
{
	switch (g_iSqKind)
	{
		case SQ_KIND_GOLDRUSH:
		{
			SideQuestGoldrush_Markers();
			return;
		}
		case SQ_KIND_DUCKS:
		{
			SideQuestDucks_Markers();
			return;
		}
		case SQ_KIND_HEIST:
		{
			SideQuestHeist_Markers();
			return;
		}
		case SQ_KIND_CART:
		{
			SideQuestCart_Markers();
			return;
		}
	}
	char score[40];
	char text[48];
	SideQuestRace_Score(score, sizeof(score));
	FormatEx(text, sizeof(text), "%s: %s", g_iSqKind == SQ_KIND_CRATE ? "Crate" : "Hot zone", score);
	SideQuestHud_Mark(SQ_ANNOTATION_ID + 3, 0, g_flSqZone, text);
}

/** Every end (won, failed, round end, map end, stop): the crate, kill race marks and pickups go, the race is over. */
void SideQuestRace_End()
{
	SideQuestCrate_Remove();
	SideQuestKills_End();
	SideQuestPickups_RemoveAll();
	g_bSqRace = false;
}
