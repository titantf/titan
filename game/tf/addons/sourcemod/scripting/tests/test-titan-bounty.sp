// Tests of the typed amounts of the casino domain (include/titan/casino.inc), which
// !setbounty reads, and of what a refused player is told. Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#undef REQUIRE_PLUGIN
#include <titan/api>
#include <titan/chat>
#define REQUIRE_PLUGIN
#include <titan/common/number>
#include <titan/common/format>
#include <titan/common/loading>
#include <titan/casino>

#include "harness.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-bounty",
	author = "Titan",
	description = "SourceMod tests of the amounts typed for a bounty",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-bounty");
	Tests_Run("Casino_ParseCents", Test_ParseCents);
	Tests_Run("Casino_ParseCents: past 32 bits", Test_ParseCentsLarge);
	Tests_Run("Casino_FailureText: who may not send credits", Test_FailureText);
	Tests_End();
}

/** The cents of `text`, or -1 when it is refused. */
static int CentsOf(const char[] text)
{
	int cents;
	return Casino_ParseCents(text, cents) ? cents : -1;
}

void Test_ParseCents()
{
	AssertEq("whole dollars", CentsOf("99"), 9900);
	AssertEq("one decimal", CentsOf("12.9"), 1290);
	AssertEq("two decimals", CentsOf("12.99"), 1299);
	AssertEq("three decimals", CentsOf("12.999"), -1);
	AssertEq("a comma", CentsOf("12,50"), -1);
	AssertEq("a minus", CentsOf("-5"), -1);
	AssertEq("empty", CentsOf(""), -1);
}

void Test_ParseCentsLarge()
{
	AssertEq("the largest bounty", CentsOf("100000"), 10000000);
	AssertEq("the most it reads", CentsOf("20000000.99"), 2000000099);
	AssertEq("one dollar more", CentsOf("20000001"), -1);
	AssertEq("wrapped to 1,000.04 before", CentsOf("42950673"), -1);
	AssertEq("twelve digits", CentsOf("999999999999"), -1);
}

/** The reason, not "please try again later": waiting does not help these players (#4624). */
void Test_FailureText()
{
	char text[128];
	Casino_FailureText(TitanEvent_Rejected, "NEW_ACCOUNT_HOLD", text, sizeof(text));
	AssertStrEq("a new account", text, "New accounts can spend credits but not send or trade them yet. You were not charged.");
	Casino_FailureText(TitanEvent_Rejected, "TRADE_BANNED", text, sizeof(text));
	AssertStrEq("a trade ban", text, "You have a trade ban. You can do this again when it ends.");
	Casino_FailureText(TitanEvent_Rejected, "PARTNER_BANNED", text, sizeof(text));
	AssertStrEq("the other player", text, "The other player cannot trade right now. You were not charged.");
	Casino_FailureText(TitanEvent_Rejected, "SOMETHING_ELSE", text, sizeof(text));
	AssertStrEq("an unknown reason", text, "That did not work. Please try again later.");
}
