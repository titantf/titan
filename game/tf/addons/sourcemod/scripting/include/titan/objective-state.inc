// What a player did so far for one objective of a Campaign challenge, the
// community goal or a contract task: the counters behind "in one life", "in one
// round" and "within N seconds". They live on the server only, so a list that
// is read again must keep them (Objective_ResumeState), and the next player in
// the same slot must not get them (Objective_ClearState).
// No game calls, so tests/test-titan-objective-state.sp includes it.
#if defined _titan_objective_state_included
 #endinput
#endif
#define _titan_objective_state_included

#define OBJECTIVE_STREAK_NONE 0
#define OBJECTIVE_STREAK_ONELIFE 1
#define OBJECTIVE_STREAK_ONEROUND 2

/** Per-objective state of the stateful filter parts. */
enum struct TitanObjectiveState
{
	int streakKind;
	int streakMax;
	int streakPoints;
	int timerCount;
	int timerSeconds;
	float timerStart;
	int timerPoints;
	int startCount;
	int startSeconds;
	int startPoints;
	bool startRan;
}

/** Nothing done yet; the rule stays. */
stock void Objective_ClearState(TitanObjectiveState st)
{
	st.streakPoints = 0;
	st.timerStart = 0.0;
	st.timerPoints = 0;
	st.startPoints = 0;
	st.startRan = false;
}

/** The list was read again: go on from `before`, with the rule that was just read. */
stock void Objective_ResumeState(TitanObjectiveState now, TitanObjectiveState before)
{
	now.streakPoints = before.streakPoints;
	now.timerStart = before.timerStart;
	now.timerPoints = before.timerPoints;
	now.startPoints = before.startPoints;
	now.startRan = before.startRan;
}

/**
 * The player (re)spawned: `onelife` streaks restart (legacy internal_spawn), and
 * with them the window of a timer stacked on one (LawState_OnLife, #1003).
 */
stock void Objective_OnSpawn(TitanObjectiveState st)
{
	if (st.streakKind == OBJECTIVE_STREAK_ONELIFE)
	{
		st.streakPoints = 0;
		st.timerPoints = 0;
		st.timerStart = 0.0;
	}
}

/** A round started/ended: round-scoped state restarts (legacy internal_roundend). */
stock void Objective_OnRound(TitanObjectiveState st)
{
	st.timerStart = 0.0;
	st.timerPoints = 0;
	st.startPoints = 0;
	st.startRan = false;
	if (st.streakKind == OBJECTIVE_STREAK_ONEROUND)
	{
		st.streakPoints = 0;
	}
}
