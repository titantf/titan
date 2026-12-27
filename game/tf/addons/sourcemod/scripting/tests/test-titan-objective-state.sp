// Tests of what "in one life", "in one round" and "within N seconds" keep when
// the list is read again (titan/objective-state.inc, titan-quests/keep-pure.sp).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/objective-state>

#define QUESTS_MAX 8
#define QUEST_ID_LEN 25

#include "harness.sp"
#include "../titan-quests/keep-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: objective state",
	author = "Titan",
	description = "SourceMod tests of the streaks and timers of goals",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-objective-state");
	Tests_Run("Objective_ResumeState", Test_Resume);
	Tests_Run("Objective_ClearState", Test_Clear);
	Tests_Run("Objective_OnSpawn", Test_Spawn);
	Tests_Run("Objective_OnRound", Test_Round);
	Tests_Run("Keep_Find", Test_Keep);
	Tests_End();
}

/** Three of five in one life, two of four in ten seconds, one since the start. */
void Fill(TitanObjectiveState st, int kind)
{
	st.streakKind = kind;
	st.streakMax = 5;
	st.streakPoints = 3;
	st.timerCount = 4;
	st.timerSeconds = 10;
	st.timerStart = 100.0;
	st.timerPoints = 2;
	st.startCount = 6;
	st.startSeconds = 60;
	st.startPoints = 1;
	st.startRan = true;
}

void Test_Resume()
{
	TitanObjectiveState before;
	Fill(before, OBJECTIVE_STREAK_ONELIFE);
	TitanObjectiveState now;
	now.streakKind = OBJECTIVE_STREAK_ONEROUND;
	now.streakMax = 7;
	now.timerCount = 8;
	now.timerSeconds = 20;
	now.startCount = 9;
	now.startSeconds = 30;
	Objective_ResumeState(now, before);
	AssertEq("points in one life go on", now.streakPoints, 3);
	AssertEq("points in time go on", now.timerPoints, 2);
	AssertTrue("from the same start", now.timerStart == 100.0);
	AssertEq("points since the round start go on", now.startPoints, 1);
	AssertTrue("the round start is known", now.startRan);
	AssertEq("the new rule: kind", now.streakKind, OBJECTIVE_STREAK_ONEROUND);
	AssertEq("the new rule: points", now.streakMax, 7);
	AssertEq("the new rule: timer points", now.timerCount, 8);
	AssertEq("the new rule: timer seconds", now.timerSeconds, 20);
	AssertEq("the new rule: start points", now.startCount, 9);
	AssertEq("the new rule: start seconds", now.startSeconds, 30);
}

void Test_Clear()
{
	TitanObjectiveState st;
	Fill(st, OBJECTIVE_STREAK_ONELIFE);
	Objective_ClearState(st);
	AssertEq("no points in one life", st.streakPoints, 0);
	AssertEq("no points in time", st.timerPoints, 0);
	AssertTrue("no timer runs", st.timerStart == 0.0);
	AssertEq("no points since the round start", st.startPoints, 0);
	AssertFalse("no round start", st.startRan);
	AssertEq("the rule stays: kind", st.streakKind, OBJECTIVE_STREAK_ONELIFE);
	AssertEq("the rule stays: points", st.streakMax, 5);
	AssertEq("the rule stays: timer", st.timerCount, 4);
	AssertEq("the rule stays: start", st.startCount, 6);
}

void Test_Spawn()
{
	TitanObjectiveState st;
	Fill(st, OBJECTIVE_STREAK_ONELIFE);
	Objective_OnSpawn(st);
	AssertEq("a new life starts again", st.streakPoints, 0);
	AssertEq("its timer too", st.timerPoints, 0);
	Fill(st, OBJECTIVE_STREAK_ONEROUND);
	Objective_OnSpawn(st);
	AssertEq("a round goes on after a death", st.streakPoints, 3);
	AssertEq("its timer too, after a death", st.timerPoints, 2);
}

void Test_Round()
{
	TitanObjectiveState st;
	Fill(st, OBJECTIVE_STREAK_ONEROUND);
	Objective_OnRound(st);
	AssertEq("a new round starts again", st.streakPoints, 0);
	AssertEq("timers too", st.timerPoints, 0);
	AssertFalse("the round start is new", st.startRan);
	Fill(st, OBJECTIVE_STREAK_ONELIFE);
	Objective_OnRound(st);
	AssertEq("one life ends with the life, not the round", st.streakPoints, 3);
}

void Test_Keep()
{
	for (int slot = 0; slot < QUESTS_MAX; slot++)
	{
		Keep_Set(slot, "");
	}
	AssertEq("nothing was there", Keep_Find("a"), -1);
	Keep_Set(0, "a");
	Keep_Set(1, "b");
	Keep_Set(2, "c");
	// "a" is done: "b" and "c" move up a place.
	AssertEq("b was second", Keep_Find("b"), 1);
	AssertEq("c was third", Keep_Find("c"), 2);
	AssertEq("a new one", Keep_Find("d"), -1);
	AssertEq("an empty slot matches nothing", Keep_Find(""), -1);
	Keep_Set(1, "");
	AssertEq("a slot that is empty now", Keep_Find("b"), -1);
}
