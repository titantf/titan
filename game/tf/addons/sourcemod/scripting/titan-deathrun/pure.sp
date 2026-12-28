// titan-deathrun: the rules and texts of the run timer (#4164) without game state: the areas of a map, when
// a run starts, ends and counts, and what the panels and the chat say. Included by titan-deathrun.sp and by
// tests/test-titan-deathrun.sp on its own. Needs <sourcemod> and <titan/run-times>.

/** The body of a TF2 player around the feet: what touches a trigger of the map. */
#define DR_BODY_SIDE 24.0
#define DR_BODY_TALL 82.0
#define DR_AREA_MAX 8192   // longest side, as DEATHRUN_LIMITS.maxAreaSide
#define DR_AREA_TALL 128   // an area whose corners are on the same floor is this high
#define DR_JUMP 512.0      // farther than that in one frame is a teleport, not a run
#define DR_MIN_MS 1000     // as DEATHRUN_LIMITS.minMs

/** How far a runner is in this round. */
enum
{
	DR_NONE = 0,   // did not start
	DR_RUNNING,
	DR_DONE,       // finished: the one time of this round
	DR_OUT         // the run ended without a time
};

/** Why a run ended without a time. */
enum
{
	DR_END_NONE = 0,
	DR_END_DEATH,
	DR_END_RESPAWN,
	DR_END_TEAM,
	DR_END_AFK,
	DR_END_NOCLIP,
	DR_END_TELEPORT,
	DR_END_CHEAT,
	DR_END_WEAPONS,
	DR_END_LEFT,
	DR_END_ROUND
};

/** The weapon groups, as DEATHRUN_WEAPON_GROUPS. */
enum
{
	DR_GROUP_NORMAL = 0,
	DR_GROUP_X10,
	DR_GROUP_X1000
};

enum struct DrRun
{
	int state;   // DR_*
	int reason;  // DR_END_*
	int ms;      // of a finished run
	int best;    // the player's best before it, 0 for none
	bool free;   // of a finished run: it goes to the free runs
}

// --- areas -------------------------------------------------------------------

/** An area of two corners in any order: its lowest corner, then its highest. False when it is too large. */
stock bool Dr_BoxOf(const float a[3], const float b[3], int box[6])
{
	for (int axis = 0; axis < 3; axis++)
	{
		box[axis] = RoundToFloor(a[axis] < b[axis] ? a[axis] : b[axis]);
		box[axis + 3] = RoundToCeil(a[axis] > b[axis] ? a[axis] : b[axis]);
	}
	if (box[5] - box[2] < DR_AREA_TALL)
	{
		box[5] = box[2] + DR_AREA_TALL;
	}
	return Dr_BoxKnown(box);
}

stock bool Dr_BoxKnown(const int box[6])
{
	for (int axis = 0; axis < 3; axis++)
	{
		int side = box[axis + 3] - box[axis];
		if (side < 1 || side > DR_AREA_MAX)
		{
			return false;
		}
	}
	return true;
}

/** Whether a body on its way from one place to another touches the area. */
stock bool Dr_BoxOnWay(const int box[6], const float from[3], const float to[3])
{
	if (!Dr_BoxKnown(box))
	{
		return false;
	}
	float enter = 0.0, leave = 1.0;
	for (int axis = 0; axis < 3; axis++)
	{
		// The area grown by the body, so the feet are one point.
		float low = float(box[axis]) - (axis == 2 ? DR_BODY_TALL : DR_BODY_SIDE);
		float high = float(box[axis + 3]) + (axis == 2 ? 0.0 : DR_BODY_SIDE);
		float way = to[axis] - from[axis];
		if (FloatAbs(way) < 0.001)
		{
			if (from[axis] < low || from[axis] > high)
			{
				return false;
			}
			continue;
		}
		float first = (low - from[axis]) / way;
		float last = (high - from[axis]) / way;
		if (first > last)
		{
			float swap = first;
			first = last;
			last = swap;
		}
		enter = first > enter ? first : enter;
		leave = last < leave ? last : leave;
		if (enter > leave)
		{
			return false;
		}
	}
	return true;
}

/** Whether a body that stands there touches the area. */
stock bool Dr_BoxHolds(const int box[6], const float at[3])
{
	return Dr_BoxOnWay(box, at, at);
}

/**
 * Whether a runner reached the area in this frame. `last` is where they were a frame ago and `speed` how fast
 * they went then. A finish can be the teleport of the map itself: the game moves the runner in the frame of the
 * touch, so after a jump the way they had before it counts, and the place they came to.
 */
stock bool Dr_Reached(const int box[6], const float last[3], const float speed[3], const float now[3], float frame)
{
	if (GetVectorDistance(last, now) <= DR_JUMP)
	{
		return Dr_BoxOnWay(box, last, now);
	}
	float ahead[3];
	for (int axis = 0; axis < 3; axis++)
	{
		ahead[axis] = last[axis] + speed[axis] * frame * 1.5;
	}
	return Dr_BoxOnWay(box, last, ahead) || Dr_BoxHolds(box, now);
}

// --- a run -------------------------------------------------------------------

/**
 * The runners are let go. On a map with a start and a finish a runner has to be in the start; without them the
 * clock runs and can never stop at a finish. False when this player has no run.
 */
stock bool Dr_Start(DrRun run, bool alive, bool away, bool areas, bool inStart)
{
	DrRun empty;
	run = empty;
	if (!alive || away || (areas && !inStart))
	{
		return false;
	}
	run.state = DR_RUNNING;
	return true;
}

/** Something ended the run. False when there was none: a finished one keeps its time. */
stock bool Dr_End(DrRun run, int reason)
{
	if (run.state != DR_RUNNING)
	{
		return false;
	}
	run.state = DR_OUT;
	run.reason = reason;
	return true;
}

/** The runner reached the finish. False when it does not count: only the first finish of a running clock does. */
stock bool Dr_Finish(DrRun run, int ms, int best, bool free)
{
	if (run.state != DR_RUNNING || ms < DR_MIN_MS)
	{
		return false;
	}
	run.state = DR_DONE;
	run.ms = ms;
	run.best = best;
	run.free = free;
	return true;
}

/**
 * Whether the round is a free run: Death typed !freerun, or no player is Death. `active` are the living players
 * on Death's team who are there, `away` those who are AFK or have a bot play for them, `died` says that a player
 * was Death and got killed: then the round was a real one.
 */
stock bool Dr_IsFree(bool freerun, int active, int away, bool died)
{
	return freerun || (active == 0 && (away > 0 || !died));
}

/** The weapon group of the server's two multipliers. */
stock int Dr_Group(bool x1000, bool x10)
{
	return x1000 ? DR_GROUP_X1000 : x10 ? DR_GROUP_X10 : DR_GROUP_NORMAL;
}

// --- texts -------------------------------------------------------------------

/** As the website has it. */
stock void Dr_GroupId(int group, char[] out, int maxlen)
{
	strcopy(out, maxlen, group == DR_GROUP_X1000 ? "x1000" : group == DR_GROUP_X10 ? "x10" : "normal");
}

/** "x1000", or "x1000, free run"; "" for a normal run with normal weapons. */
stock void Dr_KindText(int group, bool free, char[] out, int maxlen)
{
	strcopy(out, maxlen, group == DR_GROUP_X1000 ? "x1000" : group == DR_GROUP_X10 ? "x10" : "");
	if (free)
	{
		Format(out, maxlen, "%s%sfree run", out, out[0] == '\0' ? "" : ", ");
	}
}

/** Why the clock stopped, for the center panel and the chat. */
stock void Dr_EndText(int reason, char[] out, int maxlen)
{
	static const char texts[][] =
	{
		"", "you died", "you were respawned", "you changed team", "you were AFK", "noclip was used",
		"you were teleported", "a staff command changed the round", "the weapons changed", "you left", "the round ended"
	};
	strcopy(out, maxlen, reason > DR_END_NONE && reason < sizeof(texts) ? texts[reason] : "");
}

/** Whether the player is told: who died, left or lost the round knows it. */
stock bool Dr_EndTold(int reason)
{
	return reason != DR_END_NONE && reason != DR_END_DEATH && reason != DR_END_TEAM && reason != DR_END_LEFT
		&& reason != DR_END_ROUND;
}

/** The center panel, two lines: the time over "[Deathrun]" or "[Finished, 0:04.250 faster]". */
stock void Dr_CenterText(int state, int ms, int best, bool free, char[] out, int maxlen)
{
	char clock[TIMES_LEN], against[32];
	Times_Text(ms, clock, sizeof(clock));
	if (state == DR_DONE)
	{
		Timer_AgainstText(ms, best, against, sizeof(against));
		FormatEx(out, maxlen, "%s\n[Finished, %s]", clock, against);
		return;
	}
	FormatEx(out, maxlen, "%s\n[%s]", clock, free ? "Free run" : "Deathrun");
}

/** The block of the right panel: "Deathrun (x1000)", PR and WR. Empty when the settings leave nothing. */
stock void Dr_PanelText(int show, int group, bool free, int best, int record, const char[] holder, int ms, bool counting,
	char[] out, int maxlen)
{
	out[0] = '\0';
	if ((show & (TIMER_SHOW_PR | TIMER_SHOW_WR)) == 0)
	{
		return;
	}
	char kind[24];
	Dr_KindText(group, free, kind, sizeof(kind));
	FormatEx(out, maxlen, kind[0] == '\0' ? "Deathrun\n" : "Deathrun (%s)\n", kind);
	Timer_AddRecords(show, best, record, holder, ms, counting, out, maxlen);
	StrCat(out, maxlen, TIMER_PANEL_GAP); // the end of a block for titan-hud
}

/** What the runner reads: "1:02.345, a new PR, 0:04.250 faster. Place 3 of 12." */
stock void Dr_ResultText(int ms, int before, bool personal, int rank, int players, char[] out, int maxlen)
{
	char clock[TIMES_LEN], against[32];
	Times_Text(ms, clock, sizeof(clock));
	Timer_AgainstText(ms, before, against, sizeof(against));
	if (before <= 0)
	{
		FormatEx(out, maxlen, "%s, your first time here.", clock);
	}
	else
	{
		FormatEx(out, maxlen, "%s, %s%s.", clock, personal ? "a new PR, " : "", against);
	}
	if (rank > 0 && players >= rank)
	{
		Format(out, maxlen, "%s %s %d of %d.", out, personal ? "Place" : "Your best is place", rank, players);
	}
}

/** What the server reads after the runner's name: "has the new record of dr_x: 1:02.345, 0:01.000 faster than Ann." */
stock void Dr_RecordText(const char[] map, const char[] kind, int ms, int before, const char[] holder, char[] out, int maxlen)
{
	char clock[TIMES_LEN], apart[TIMES_LEN];
	Times_Text(ms, clock, sizeof(clock));
	FormatEx(out, maxlen, "has the %s record of %s%s%s%s: %s", before > 0 ? "new" : "first", map, kind[0] == '\0' ? "" : " (", kind,
		kind[0] == '\0' ? "" : ")", clock);
	if (before > ms)
	{
		Times_Text(Times_Apart(ms, before), apart, sizeof(apart));
		Format(out, maxlen, "%s, %s faster than %s", out, apart, holder);
	}
	StrCat(out, maxlen, ".");
}

/** A map name that can be asked for: letters, numbers and _ - . only. */
stock bool Dr_IsMapName(const char[] map)
{
	for (int i = 0; map[i] != '\0'; i++)
	{
		if (!IsCharAlpha(map[i]) && !IsCharNumeric(map[i]) && map[i] != '_' && map[i] != '-' && map[i] != '.')
		{
			return false;
		}
	}
	return map[0] != '\0';
}
