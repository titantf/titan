// Tests of the rules of the zombie modes (titan-infection/rules-pure.sp,
// titantf/titan#378 and #336). Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-infection/rules-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-infection",
	author = "Titan",
	description = "SourceMod tests of titan-infection/rules-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-infection");
	Tests_Run("Command words", Test_Parse);
	Tests_Run("First infected", Test_First);
	Tests_Run("Who joins a round", Test_Join);
	Tests_Run("Scientists", Test_Scientists);
	Tests_Run("Samples needed", Test_Samples);
	Tests_Run("Class speed and health", Test_Class);
	Tests_Run("Infection winner", Test_JudgeInfection);
	Tests_Run("Escape winner", Test_JudgeEscape);
	Tests_Run("Maps and modes", Test_Where);
	Tests_Run("Way out", Test_Evac);
	Tests_Run("Clock", Test_Clock);
	Tests_Run("Robot voice", Test_Voice);
	Tests_End();
}

void Test_Parse()
{
	AssertTrue("infection", Rules_ParseKind("Infection") == InfectionKind_Infection);
	AssertTrue("escape", Rules_ParseKind("escape") == InfectionKind_Escape);
	AssertTrue("status", Rules_ParseKind("status") == InfectionKind_None);
	AssertTrue("empty", Rules_ParseKind("") == InfectionKind_None);
}

void Test_First()
{
	AssertEq("alone", Rules_FirstInfected(1, 8), 0);
	AssertEq("two", Rules_FirstInfected(2, 8), 1);
	AssertEq("eight", Rules_FirstInfected(8, 8), 1);
	AssertEq("nine", Rules_FirstInfected(9, 8), 2);
	AssertEq("full", Rules_FirstInfected(32, 8), 4);
	AssertEq("a human is left", Rules_FirstInfected(4, 1), 3);
	AssertEq("no ratio", Rules_FirstInfected(10, 0), 1);
}

void Test_Join()
{
	AssertTrue("on BLU during a round", Rules_ArmsInPlace(true, InfectionRole_Infected, true));
	AssertFalse("on RED: moved and spawned again", Rules_ArmsInPlace(true, InfectionRole_Infected, false));
	AssertFalse("before a round", Rules_ArmsInPlace(true, InfectionRole_Human, true));
	AssertFalse("infected already", Rules_ArmsInPlace(false, InfectionRole_Infected, true));
}

void Test_Scientists()
{
	AssertEq("none", Rules_Scientists(0), 0);
	AssertEq("last human", Rules_Scientists(1), 1);
	AssertEq("six", Rules_Scientists(6), 1);
	AssertEq("seven", Rules_Scientists(7), 2);
	AssertEq("many", Rules_Scientists(90), 4);
}

void Test_Samples()
{
	AssertEq("small", Rules_SamplesNeeded(4), 4);
	AssertEq("twelve", Rules_SamplesNeeded(12), 6);
	AssertEq("many", Rules_SamplesNeeded(100), 8);
}

void Test_Class()
{
	AssertTrue("a zombie heavy is faster", FloatAbs(Rules_SpeedMult(6, 330.0) - 1.4348) < 0.001);
	AssertTrue("a robot scout is slower", FloatAbs(Rules_SpeedMult(1, 300.0) - 0.75) < 0.001);
	AssertTrue("never over the top", FloatAbs(Rules_SpeedMult(6, 900.0) - 1.45) < 0.001);
	AssertTrue("never too slow", FloatAbs(Rules_SpeedMult(1, 100.0) - 0.75) < 0.001);
	AssertEq("heavy", Rules_ClassHealth(6), 300);
	AssertEq("no class", Rules_ClassHealth(0), 125);
	AssertEq("a wrong class", Rules_ClassHealth(12), 125);
}

void Test_JudgeInfection()
{
	InfectionKind kind = InfectionKind_Infection;
	AssertTrue("goes on", Rules_Judge(kind, 5, 100, 2, 6, false, 0) == InfectionSide_None);
	AssertTrue("nobody left", Rules_Judge(kind, 0, 100, 2, 6, false, 0) == InfectionSide_Infected);
	AssertTrue("vaccine", Rules_Judge(kind, 1, 100, 6, 6, false, 0) == InfectionSide_Humans);
	AssertTrue("vaccine too late", Rules_Judge(kind, 0, 100, 6, 6, false, 0) == InfectionSide_Infected);
	AssertTrue("no vaccine in time", Rules_Judge(kind, 5, 0, 5, 6, false, 0) == InfectionSide_Infected);
	AssertTrue("vaccine in the last second", Rules_Judge(kind, 5, 0, 6, 6, false, 0) == InfectionSide_Humans);
}

void Test_JudgeEscape()
{
	InfectionKind kind = InfectionKind_Escape;
	AssertTrue("samples mean nothing", Rules_Judge(kind, 5, 100, 0, 0, false, 0) == InfectionSide_None);
	AssertTrue("waiting at the way out", Rules_Judge(kind, 5, 10, 0, 0, true, 5) == InfectionSide_None);
	AssertTrue("got away", Rules_Judge(kind, 5, 0, 0, 0, true, 1) == InfectionSide_Humans);
	AssertTrue("nobody at the way out", Rules_Judge(kind, 5, 0, 0, 0, true, 0) == InfectionSide_Infected);
	AssertTrue("no way out on this map", Rules_Judge(kind, 1, 0, 0, 0, false, 0) == InfectionSide_Humans);
	AssertTrue("nobody left", Rules_Judge(kind, 0, 30, 0, 0, true, 0) == InfectionSide_Infected);
}

void Test_Where()
{
	AssertTrue("koth", Rules_MapOk("koth_viaduct"));
	AssertTrue("payload race", Rules_MapOk("plr_hightower"));
	AssertTrue("zombie escape map", Rules_MapOk("ze_example"));
	AssertFalse("mvm", Rules_MapOk("mvm_mannworks"));
	AssertFalse("trade", Rules_MapOk("trade_plaza"));
	AssertTrue("plain", Rules_ModeOk(""));
	AssertTrue("halloween", Rules_ModeOk("halloween"));
	AssertFalse("x1000", Rules_ModeOk("x1000"));
}

void Test_Evac()
{
	float at[3] = { 100.0, 0.0, 50.0 };
	float near[3] = { 250.0, 0.0, 60.0 };
	float beside[3] = { 400.0, 0.0, 50.0 };
	float above[3] = { 100.0, 0.0, 300.0 };
	AssertTrue("near", Rules_AtEvac(near, at));
	AssertFalse("beside", Rules_AtEvac(beside, at));
	AssertFalse("a floor above", Rules_AtEvac(above, at));
}

void Test_Clock()
{
	char text[16];
	Rules_Clock(307, text, sizeof(text));
	AssertStrEq("minutes", text, "5:07");
	Rules_Clock(-3, text, sizeof(text));
	AssertStrEq("never under zero", text, "0:00");
}

void Test_Voice()
{
	char line[PLATFORM_MAX_PATH];
	AssertTrue("heavy", Rules_RobotVoice("vo/heavy_battlecry01.mp3", 6, line, sizeof(line)));
	AssertStrEq("heavy line", line, "vo/mvm/norm/heavy_mvm_battlecry01.mp3");
	AssertTrue("demoman", Rules_RobotVoice("vo/demoman_jeers02.mp3", 4, line, sizeof(line)));
	AssertStrEq("demoman line", line, "vo/mvm/norm/demoman_mvm_jeers02.mp3");
	AssertFalse("another class", Rules_RobotVoice("vo/heavy_battlecry01.mp3", 5, line, sizeof(line)));
	AssertFalse("announcer", Rules_RobotVoice("vo/announcer_warning.mp3", 6, line, sizeof(line)));
	AssertFalse("no class", Rules_RobotVoice("vo/_x.mp3", 0, line, sizeof(line)));
}
