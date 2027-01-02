// Tests of the modes each team contract kind fits (titan-missions/
// sidequest-modes.sp, #1663) and of the co-op rules of the quiz and the quick
// kinds (sidequest-quick-rules.sp). Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-missions/sidequest-rules.sp"
#include "../titan-missions/sidequest-rules-race.sp"
#include "../titan-missions/sidequest-quick-rules.sp"
#include "../titan-missions/sidequest-kills-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-missions kinds and modes",
	author = "Titan",
	description = "SourceMod tests of titan-missions/sidequest-modes.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-missions-sq-modes");
	Tests_Run("every kind has modes", Test_EveryKind);
	Tests_Run("kinds that need two teams", Test_TwoTeams);
	Tests_Run("SideQuest_MvMOnly", Test_OnlyMvM);
	Tests_Run("SideQuest_MisfitWhy", Test_Why);
	Tests_Run("story maps", Test_Story);
	Tests_Run("SideQuest_CoopResult", Test_Coop);
	Tests_Run("SideQuest_AskGoal", Test_Goal);
	Tests_End();
}

void Test_EveryKind()
{
	for (int kind = 0; kind < SQ_KIND_COUNT; kind++)
	{
		char name[48];
		FormatEx(name, sizeof(name), "%s has modes", g_sSqKindIds[kind]);
		AssertTrue(name, (g_iSqKindModes[kind] & SQ_FIT_ALL) != 0);
	}
}

void Test_TwoTeams()
{
	for (int kind = 0; kind < SQ_KIND_COUNT; kind++)
	{
		if (SideQuest_IsRaceKind(kind) || (SideQuest_IsKillRace(kind) && !SideQuest_IsAskKind(kind)))
		{
			char name[48];
			FormatEx(name, sizeof(name), "%s only with two teams", g_sSqKindIds[kind]);
			AssertEq(name, g_iSqKindModes[kind], SQ_FIT_NORMAL);
		}
	}
	AssertFalse("target elimination not on MvM", SideQuest_FitsMode(SQ_KIND_TARGET, SQ_FIT_MVM));
	AssertFalse("nor on Attack on Teufort", SideQuest_FitsMode(SQ_KIND_TARGET, SQ_FIT_ONETEAM));
	AssertTrue("the quiz has a co-op version", SideQuest_FitsMode(SQ_KIND_QUIZ, SQ_FIT_MVM));
	AssertFalse("no class change on MvM", SideQuest_FitsMode(SQ_KIND_CLASS, SQ_FIT_MVM));
}

void Test_OnlyMvM()
{
	AssertTrue("money", SideQuest_MvMOnly(SQ_KIND_MONEY));
	AssertFalse("money off MvM", SideQuest_FitsMode(SQ_KIND_MONEY, SQ_FIT_NORMAL));
	AssertFalse("money needs waves", SideQuest_FitsMode(SQ_KIND_MONEY, SQ_FIT_ONETEAM));
	AssertFalse("defuse", SideQuest_MvMOnly(SQ_KIND_DEFUSE));
	AssertTrue("Titan.TF says", SideQuest_FitsMode(SQ_KIND_SIMON, SQ_FIT_NORMAL));
	AssertFalse("Titan.TF says on MvM (#1245)", SideQuest_FitsMode(SQ_KIND_SIMON, SQ_FIT_MVM));
	AssertFalse("Titan.TF says on AOT (#1245)", SideQuest_FitsMode(SQ_KIND_SIMON, SQ_FIT_ONETEAM));
}

void Test_Why()
{
	char why[96];
	SideQuest_MisfitWhy(SQ_KIND_TARGET, SQ_FIT_MVM, why, sizeof(why));
	AssertStrEq("two teams", why, "it needs two player teams, MvM has one");
	SideQuest_MisfitWhy(SQ_KIND_CART, SQ_FIT_ONETEAM, why, sizeof(why));
	AssertStrEq("two teams on AOT", why, "it needs two player teams, this mode has one");
	SideQuest_MisfitWhy(SQ_KIND_CLASS, SQ_FIT_MVM, why, sizeof(why));
	AssertStrEq("class change", why, "it needs a class change, which costs upgrades");
	SideQuest_MisfitWhy(SQ_KIND_SUPPLY, SQ_FIT_ONETEAM, why, sizeof(why));
	AssertStrEq("waves", why, "it needs a wave, this mode has none");
	SideQuest_MisfitWhy(SQ_KIND_GIANT, SQ_FIT_NORMAL, why, sizeof(why));
	AssertStrEq("MvM only", why, "MvM only: this kind needs the robots and waves of Mann vs. Machine");
}

void Test_Story()
{
	static const int out[] = { SQ_KIND_FORT, SQ_KIND_GIANT, SQ_KIND_TANK, SQ_KIND_MONEY, SQ_KIND_ESCORT, SQ_KIND_DEFEND, SQ_KIND_NOUPGRADES, SQ_KIND_CRITS };
	char name[48], why[96];
	for (int i = 0; i < sizeof(out); i++)
	{
		FormatEx(name, sizeof(name), "no %s on a story map", g_sSqKindIds[out[i]]);
		AssertFalse(name, SideQuest_FitsMode(out[i], SQ_FIT_STORY));
		FormatEx(name, sizeof(name), "%s still on MvM", g_sSqKindIds[out[i]]);
		AssertTrue(name, SideQuest_FitsMode(out[i], SQ_FIT_MVM));
	}
	AssertTrue("the quiz runs there", SideQuest_FitsMode(SQ_KIND_QUIZ, SQ_FIT_STORY));
	AssertTrue("so does a taunt", SideQuest_FitsMode(SQ_KIND_TAUNT, SQ_FIT_STORY));
	SideQuest_MisfitWhy(SQ_KIND_FORT, SQ_FIT_STORY, why, sizeof(why));
	AssertStrEq("why no fort", why, "not on a story map: it needs a hatch, a route, waves or the team in one place");
	SideQuest_MisfitWhy(SQ_KIND_TARGET, SQ_FIT_STORY, why, sizeof(why));
	AssertStrEq("two teams", why, "it needs two player teams, MvM has one");
	SideQuest_ModeName(SQ_FIT_STORY, name, sizeof(name));
	AssertStrEq("its name in the log", name, "story map");
}

void Test_Coop()
{
	AssertEq("running", SideQuest_CoopResult(1, 5, false), 0);
	AssertEq("nobody yet", SideQuest_CoopResult(0, 5, false), 0);
	AssertEq("the whole team", SideQuest_CoopResult(5, 5, false), 1);
	AssertEq("time up, one was right", SideQuest_CoopResult(1, 5, true), 1);
	AssertEq("time up, nobody", SideQuest_CoopResult(0, 5, true), -1);
	AssertEq("an empty team is not done", SideQuest_CoopResult(0, 0, false), 0);
}

void Test_Goal()
{
	char goal[96];
	SideQuest_AskGoal(true, "answer the quiz question right", goal, sizeof(goal));
	AssertStrEq("race", goal, "Be the first to answer the quiz question right");
	SideQuest_AskGoal(false, "answer the quiz question right", goal, sizeof(goal));
	AssertStrEq("co-op", goal, "Answer the quiz question right before time runs out");
	AssertTrue("the quiz has a menu", SideQuest_IsMenuKind(SQ_KIND_QUIZ));
	AssertTrue("the sentence has a menu", SideQuest_IsMenuKind(SQ_KIND_SENTENCE));
	AssertFalse("a sum has none", SideQuest_IsMenuKind(SQ_KIND_MATH));
	AssertFalse("a word backwards has none", SideQuest_IsMenuKind(SQ_KIND_REVERSE));
}
