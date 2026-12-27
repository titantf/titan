// The words of the party menus (titan-players/party_pure.sp, titantf/titan#2202).
// Part of test-titan-players.sp.

#include "../titan-players/party_pure.sp"

void Party_RunTests()
{
	Tests_Run("Party_MemberNote", Test_PartyMemberNote);
	Tests_Run("Party_Left", Test_PartyLeft);
	Tests_Run("Party_Count", Test_PartyCount);
	Tests_Run("Party_On", Test_PartyOn);
	Tests_Run("Party_JoinRow", Test_PartyJoinRow);
}

void Test_PartyMemberNote()
{
	char note[64];
	Party_MemberNote(note, sizeof(note), true, false, true, "Titan 1");
	AssertStrEq("on this server", note, "ready, here");
	Party_MemberNote(note, sizeof(note), false, true, false, "");
	AssertStrEq("away", note, "not ready, away");
	Party_MemberNote(note, sizeof(note), true, false, false, "Titan 2");
	AssertStrEq("on another server", note, "ready, playing");
	Party_MemberNote(note, sizeof(note), true, false, false, "");
	AssertStrEq("on the website", note, "ready");
}

void Test_PartyLeft()
{
	char left[32];
	Party_Left(left, sizeof(left), 120);
	AssertStrEq("two minutes", left, "2 minutes");
	Party_Left(left, sizeof(left), 118);
	AssertStrEq("the way took two seconds", left, "2 minutes");
	Party_Left(left, sizeof(left), 60);
	AssertStrEq("one minute", left, "1 minute");
	Party_Left(left, sizeof(left), 40);
	AssertStrEq("less than a minute", left, "40 seconds");
	Party_Left(left, sizeof(left), 1);
	AssertStrEq("one second", left, "1 second");
	Party_Left(left, sizeof(left), -5);
	AssertStrEq("over", left, "0 seconds");
}

void Test_PartyCount()
{
	char count[16];
	Party_Count(count, sizeof(count), 3, 6);
	AssertStrEq("not enough yet", count, "3/6");
	Party_Count(count, sizeof(count), 8, 6);
	AssertStrEq("enough", count, "8");
}

void Test_PartyOn()
{
	static const char ways[][] = { "pick", "party", "queue", "challenge", "playing" };
	char text[64];
	for (int i = 0; i < sizeof(ways); i++)
	{
		Party_On(text, sizeof(text), ways[i]);
		AssertTrue(ways[i], text[0] != '\0' && strlen(text) <= 32);
	}
	Party_On(text, sizeof(text), "");
	AssertStrEq("not at all", text, "");
}

void Test_PartyJoinRow()
{
	char row[64];
	Party_JoinRow(row, sizeof(row), false, 2, 6);
	AssertStrEq("open party", row, "Join a party (2/6)");
	Party_JoinRow(row, sizeof(row), true, 10, 12);
	AssertStrEq("the leader answers", row, "Ask to join a party (10/12)");
	AssertTrue("fits a row", strlen(row) <= 32);
}
