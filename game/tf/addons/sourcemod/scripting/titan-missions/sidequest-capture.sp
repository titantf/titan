// titan-missions: "capture the point" (#1277), like a real TF2 control point.
// The progress is a percent (sidequest-capture-rules.sp): one capper fills it
// in SQ_CAPTURE_HOLD seconds, more capture faster (a Scout counts twice), both
// teams on it pause it, the enemy alone reverts it and an empty point slowly
// slips back. The zone is a stock control point (sidequest-look.sp); the
// status line, side panel, marker and boss bar show the percent. Annotations
// and the side panel (a key hint) read "%...%" as a key bind and print
// "< NOT BOUND >", so these texts use the full-width "％", which draws as a
// percent sign (#1283, #1307).

/** One tick: 1 captured, -1 the clock ran out, 0 still running. */
int SideQuestCapture_Tick(bool timeUp, char[] status, int maxlen, char[] why, int whyLen)
{
	int owners;
	int enemies;
	int cappers;
	SideQuestZone_CountCappers(owners, enemies, cappers);
	g_flSqProgress = SideQuest_CapturePercentStep(g_flSqProgress, cappers, enemies, SQ_CAPTURE_HOLD, SQ_TICK);
	g_bSqLookCapturing = cappers > 0 && enemies == 0;
	SideQuestZone_Ring(owners > 0 && enemies > 0);
	SideQuestPoint_Tick(cappers > 0 ? g_iSqTeam : 0, cappers > 0 && enemies > 0);
	int percent = RoundToFloor(g_flSqProgress);
	switch (SideQuest_CaptureState(g_flSqProgress, cappers, enemies))
	{
		case 1:
		{
			FormatEx(status, maxlen, "Capturing %d％, %d on the point", percent, owners);
		}
		case 0:
		{
			FormatEx(status, maxlen, "Captured %d％, contested", percent);
		}
		case -1:
		{
			char cause[32];
			if (enemies == 0)
			{
				strcopy(cause, sizeof(cause), "stand on the point");
			}
			else
			{
				strcopy(cause, sizeof(cause), QL_IsMvM() ? "robots on the point" : "the enemy is on the point");
			}
			FormatEx(status, maxlen, "Captured %d％, reverting: %s", percent, cause);
		}
		default:
		{
			strcopy(status, maxlen, "Captured 0％: stand on the point");
		}
	}
	if (g_flSqProgress >= g_flSqGoal)
	{
		return 1;
	}
	if (timeUp)
	{
		strcopy(why, whyLen, "the clock ran out");
		return -1;
	}
	return 0;
}

void SideQuestCapture_Markers()
{
	char text[48];
	FormatEx(text, sizeof(text), "Capture point: %d％", RoundToFloor(g_flSqProgress));
	SideQuestHud_Mark(SQ_ANNOTATION_ID + 3, 0, g_flSqZone, text);
}

/**
 * The boss bar fills as the point is captured. In tenths of a percent and at
 * least 1, so the bar shows from the start (0 hides it).
 */
bool SideQuestCapture_BarHealth(int &health, int &most, char[] name, int maxlen)
{
	most = 1000;
	health = RoundToFloor(g_flSqProgress * 10.0);
	if (health < 1)
	{
		health = 1;
	}
	else if (health > most)
	{
		health = most;
	}
	strcopy(name, maxlen, "The control point");
	return true;
}
