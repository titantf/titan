// Tests of titan-mvm/wave-team-pure.sp (#1443): how many defenders a wave counts for.
// Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-mvm/wave-team-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm team of a wave",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/wave-team-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-wave-team");
	Tests_Run("the seconds a team needs", Test_Least);
	Tests_Run("one team for the whole wave", Test_Whole);
	Tests_Run("a long wave", Test_Long);
	Tests_Run("a short wave", Test_Short);
	Tests_Run("the time of larger teams counts for the smaller ones", Test_Larger);
	Tests_Run("the parts of a wave are added up", Test_Parts);
	Tests_Run("a new wave starts at nothing", Test_NewWave);
	Tests_Run("numbers that can't be are left out", Test_Range);
	Tests_End();
}

static void Play(WaveTeam team, int defenders, int seconds)
{
	for (int i = 0; i < seconds; i++)
	{
		team.Second(defenders);
	}
}

void Test_Least()
{
	AssertEq("1 s", WaveTeam_Least(1), 1);
	AssertEq("90 s", WaveTeam_Least(90), 30);
	AssertEq("100 s, rounded up", WaveTeam_Least(100), 34);
	AssertEq("179 s", WaveTeam_Least(179), 60);
	AssertEq("180 s", WaveTeam_Least(180), 60);
	AssertEq("an hour", WaveTeam_Least(3600), 60);
}

void Test_Whole()
{
	WaveTeam team;
	AssertEq("nothing counted", team.Size(), 0);
	Play(team, 6, 200);
	AssertEq("six", team.Size(), 6);
	WaveTeam nobody;
	Play(nobody, 0, 200);
	AssertEq("nobody", nobody.Size(), 0);
}

void Test_Long()
{
	WaveTeam team;
	Play(team, 2, 540);
	Play(team, 5, 59);
	AssertEq("59 s", team.Size(), 2);
	Play(team, 5, 1);
	AssertEq("60 s", team.Size(), 5);
	Play(team, 2, 600);
	AssertEq("it stays", team.Size(), 5);
}

void Test_Short()
{
	WaveTeam team;
	Play(team, 1, 61);
	Play(team, 3, 29);
	AssertEq("29 of 90 s", team.Size(), 1);
	WaveTeam third;
	Play(third, 1, 60);
	Play(third, 3, 30);
	AssertEq("30 of 90 s", third.Size(), 3);
}

void Test_Larger()
{
	WaveTeam team;
	Play(team, 1, 500);
	Play(team, 6, 20);
	Play(team, 5, 20);
	Play(team, 4, 20);
	AssertEq("four or more for 60 s", team.Size(), 4);
}

void Test_Parts()
{
	WaveTeam team;
	for (int i = 0; i < 3; i++)
	{
		Play(team, 2, 100);
		Play(team, 4, 20);
	}
	AssertEq("three times 20 s", team.Size(), 4);
}

void Test_NewWave()
{
	WaveTeam team;
	Play(team, 6, 300);
	team.NewWave();
	AssertEq("nothing", team.Size(), 0);
	Play(team, 2, 100);
	AssertEq("two", team.Size(), 2);
}

void Test_Range()
{
	WaveTeam team;
	Play(team, -1, 100);
	Play(team, MAXPLAYERS + 1, 100);
	AssertEq("nothing counted", team.total, 0);
	Play(team, MAXPLAYERS, 100);
	AssertEq("a full server", team.Size(), MAXPLAYERS);
}
