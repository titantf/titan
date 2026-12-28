// The rules of the MvM /ready vote (game/server/plugins/mvm_speedmode.sp, #1439), without any
// game call: which votes are refused, when everyone is readied up and when it ends. Tested by
// tests/test-titan-readyvote.sp.
#if defined _titan_readyvote_included
 #endinput
#endif
#define _titan_readyvote_included

/** What a passed vote turned on. */
enum ReadyMode
{
	ReadyMode_Off,
	ReadyMode_Wave,   // one wave: every try at it, until it is won
	ReadyMode_Map     // every wave until the map ends or it is voted off
}

enum ReadyRefusal
{
	ReadyRefusal_None,
	ReadyRefusal_AlreadyOn,
	ReadyRefusal_AlreadyOff,
	ReadyRefusal_NotSetup,
	ReadyRefusal_AllReady
}

/** Seconds into a setup before everyone is readied up. TF2 restarts the round after a lost wave. */
#define READYVOTE_SETTLE 1.0
#define READYVOTE_SETTLE_LOST 3.0

/** TF2 takes no ready or unready in the last seconds of its countdown (10 seconds, a little over for the tick). */
#define READYVOTE_COUNTDOWN 10.5

/** Seconds before Fast mode readies everyone: the first wave, then the others. */
#define READYVOTE_FAST_FIRST 30.0
#define READYVOTE_FAST_NEXT 10.0

/**
 * Turning it on needs the setup phase. Turning it off never does: with it on a setup is
 * too short to vote in.
 */
stock ReadyRefusal ReadyVote_Refusal(ReadyMode mode, ReadyMode want, bool setup, bool allReady)
{
	if (want == ReadyMode_Off)
	{
		return mode == ReadyMode_Off ? ReadyRefusal_AlreadyOff : ReadyRefusal_None;
	}
	if (want == mode || mode == ReadyMode_Map)
	{
		return ReadyRefusal_AlreadyOn;
	}
	if (!setup)
	{
		return ReadyRefusal_NotSetup;
	}
	return want == ReadyMode_Wave && allReady ? ReadyRefusal_AllReady : ReadyRefusal_None;
}

/** More than half of the votes cast. */
stock bool ReadyVote_Passed(int yes, int total)
{
	return total > 0 && yes * 2 > total;
}

/** Is it time to ready everyone up? Never with only AFK defenders, so no empty wave starts. */
stock bool ReadyVote_Due(ReadyMode mode, float setupFor, bool lost, int active)
{
	return mode != ReadyMode_Off && active > 0
		&& setupFor >= (lost ? READYVOTE_SETTLE_LOST : READYVOTE_SETTLE);
}

/** Does this defender count as there? Not AFK, or readied up by hand (not `byPlugin`) while AFK. */
stock bool ReadyVote_IsPresent(bool afk, bool ready, bool byPlugin)
{
	return !afk || (ready && !byPlugin);
}

/** TF2's final countdown runs: `left` is what m_flRestartRoundTime has to go, below 0 with no clock. */
stock bool ReadyVote_CountingDown(float left)
{
	return left > 0.0 && left <= READYVOTE_COUNTDOWN;
}

/** Only AFK defenders are left and TF2's clock runs, `left` as above: it is stopped, so no empty wave starts (#2097). */
stock bool ReadyVote_StopsClock(int defenders, int active, float left)
{
	return defenders > 0 && active == 0 && left > 0.0;
}

/**
 * A ready player left the team, `ready` are still ready and TF2's clock ends at `clock`, below 0 with none. It is
 * stopped also when its time is over: with nobody on the server it starts the wave for the next one who joins.
 */
stock bool ReadyVote_LeaverStopsClock(int ready, float clock)
{
	return ready == 0 && clock > 0.0;
}

/**
 * When Fast mode readies everyone up; 0.0: it does not count. `due` is the last answer. It counts from the first
 * moment that Fast mode is on and an active defender is there, so a vote that passes late in a setup, or the
 * first player on an empty server, still gets the whole wait.
 */
stock float ReadyVote_FastDue(bool fast, int active, bool firstWave, float due, float now)
{
	if (!fast || active == 0)
	{
		return 0.0;
	}
	return due > 0.0 ? due : now + (firstWave ? READYVOTE_FAST_FIRST : READYVOTE_FAST_NEXT);
}

/** The mode after wave `won` was won: a one-wave vote for wave `target` ends there. */
stock ReadyMode ReadyVote_AfterWin(ReadyMode mode, int won, int target)
{
	return mode == ReadyMode_Wave && won >= target ? ReadyMode_Off : mode;
}

/** The mode in a setup for wave `wave`: a one-wave vote ends when the mission or the wave changed. */
stock ReadyMode ReadyVote_InSetup(ReadyMode mode, bool sameMission, int wave, int target)
{
	return mode == ReadyMode_Wave && (!sameMission || wave != target) ? ReadyMode_Off : mode;
}

/** "wave", "map" or "off" after the command; false for anything else. */
stock bool ReadyVote_Parse(const char[] text, ReadyMode &mode)
{
	if (StrEqual(text, "wave", false))
	{
		mode = ReadyMode_Wave;
		return true;
	}
	if (StrEqual(text, "map", false))
	{
		mode = ReadyMode_Map;
		return true;
	}
	if (StrEqual(text, "off", false))
	{
		mode = ReadyMode_Off;
		return true;
	}
	return false;
}
