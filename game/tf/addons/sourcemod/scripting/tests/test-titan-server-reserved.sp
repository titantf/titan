// Tests of titan-server/reserved-early-pure.sp: who is refused while their map still loads, on a full server (#4870).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-server/reserved-early-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-server early check of the reserved slots",
	author = "Titan",
	description = "SourceMod tests of titan-server/reserved-early-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-server-reserved");
	Tests_Run("Reserved_EarlyAnswer refuses on a full server", Test_Refuse);
	Tests_Run("Reserved_EarlyAnswer waits for the live role", Test_Wait);
	Tests_Run("Reserved_EarlyAnswer leaves the rest to the later check", Test_Stop);
	Tests_Run("Reserved_IsMemberRole Titan+ and staff", Test_Member);
	Tests_End();
}

void Test_Refuse()
{
	AssertTrue("live role, no Titan+, no room", Reserved_EarlyAnswer(true, true, false, false) == ReservedEarly_Refuse);
}

void Test_Wait()
{
	AssertTrue("no answer yet, full", Reserved_EarlyAnswer(false, false, false, false) == ReservedEarly_Wait);
	AssertTrue("no answer yet, room", Reserved_EarlyAnswer(false, false, false, true) == ReservedEarly_Wait);
	AssertTrue("a saved copy says member", Reserved_EarlyAnswer(false, false, true, false) == ReservedEarly_Wait);
	// The first answer, from before the website knows their session: the role comes with the next one.
	AssertTrue("an answer without a role, full", Reserved_EarlyAnswer(true, false, false, false) == ReservedEarly_Wait);
	AssertTrue("an answer without a role, room", Reserved_EarlyAnswer(true, false, false, true) == ReservedEarly_Wait);
	AssertTrue("an answer without a role, a saved copy says member", Reserved_EarlyAnswer(true, false, true, false) == ReservedEarly_Wait);
}

void Test_Stop()
{
	AssertTrue("room", Reserved_EarlyAnswer(true, true, false, true) == ReservedEarly_Stop);
	AssertTrue("Titan+ or staff", Reserved_EarlyAnswer(true, true, true, false) == ReservedEarly_Stop);
}

void Test_Member()
{
	AssertTrue("Titan+", Reserved_IsMemberRole("user", "t"));
	AssertTrue("Titan+ with other flags", Reserved_IsMemberRole("user", "ot"));
	AssertTrue("root", Reserved_IsMemberRole("user", "z"));
	AssertTrue("a staff role without flags", Reserved_IsMemberRole("moderator", ""));
	AssertFalse("nobody special", Reserved_IsMemberRole("user", ""));
	AssertFalse("another flag", Reserved_IsMemberRole("user", "o"));
	AssertFalse("no role known", Reserved_IsMemberRole("", ""));
}
