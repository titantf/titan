// titan-mvm: how much of the mission XP a run with skipped waves pays (#2712). Used by rating-times.sp.
//
// A vote (!wave) or staff can jump to another wave of the mission. Winning only the last wave then paid the
// XP of the whole mission. After a jump it pays the share of waves the team really won: 2 of 7 waves, 2/7 of
// the XP. A wave won twice counts once, so going back to a wave costs nothing. A run without a jump always
// pays all of it. titan-economy asks through TitanMvm_MissionXpPercent.

static bool s_bShareJumped;                 // this run skipped to a wave
static bool s_bShareWon[TIMES_WAVES + 1];
static int s_iShareJumpTick = -1;
static bool s_bShareDone;                   // the mission was won: what comes next is another run

void MissionShare_Init()
{
	HookEventEx("mvm_reset_stats", Event_ShareReset, EventHookMode_PostNoCopy);
	HookEvent("mvm_mission_complete", Event_ShareDone, EventHookMode_PostNoCopy);
}

/** Another map or mission, or this one from the start. */
void MissionShare_Clear()
{
	s_iShareJumpTick = -1; // the count starts again on another map
	s_bShareJumped = false;
	s_bShareDone = false;
	for (int wave = 0; wave <= TIMES_WAVES; wave++)
	{
		s_bShareWon[wave] = false;
	}
}

/** From times-cheats.sp, before TF2 jumps, with or without money to start with. */
void MissionShare_OnJump()
{
	if (s_bShareDone)
	{
		MissionShare_Clear();
	}
	s_bShareJumped = true;
	s_iShareJumpTick = GetGameTickCount();
}

public void Event_ShareReset(Event event, const char[] name, bool dontBroadcast)
{
	if (s_iShareJumpTick != GetGameTickCount())
	{
		MissionShare_Clear();
	}
}

public void Event_ShareDone(Event event, const char[] name, bool dontBroadcast)
{
	s_bShareDone = true;
}

/** From Rating_OnWaveEnd, for a won wave. */
void MissionShare_OnWaveWon(int wave)
{
	if (wave >= 1 && wave <= TIMES_WAVES)
	{
		s_bShareWon[wave] = true;
	}
}

/** `percent` of the mission XP, less after a jump. Asked when the mission is won, so its last wave is won. */
int MissionShare_Of(int percent)
{
	int total = Mvm_TotalWaves();
	if (!s_bShareJumped || total <= 1 || total > TIMES_WAVES)
	{
		return percent;
	}
	int won = 1;
	for (int wave = 1; wave < total; wave++)
	{
		won += s_bShareWon[wave] ? 1 : 0;
	}
	LogMessage("mission XP: waves were skipped, %d of %d won (#2712)", won, total);
	return Rating_JumpShare(percent, won, total);
}
