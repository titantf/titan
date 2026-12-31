// Tests of titan-consumables/results_keep.sp: the unfinished uses that a restart must not lose.
// Keep_Load on the same file is what a restart does. Runs on a server: game/tests/plugin-tests.sh.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-consumables/results_keep.sp"

#define PLAYER_A "76561197960265729"
#define PLAYER_B "76561197960265730"

public Plugin myinfo =
{
	name = "Titan tests: consumables and a restart",
	author = "Titan",
	description = "SourceMod tests of titan-consumables/results_keep.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

static char s_sPath[PLATFORM_MAX_PATH];

public void OnPluginStart()
{
	BuildPath(Path_SM, s_sPath, sizeof(s_sPath), "data/titan-consumables-keep-test.txt");
	Tests_Begin("titan-consumables-keep");
	Tests_Run("A use of this run is not refunded", Test_ThisRun);
	Tests_Run("A restart leaves the unfinished uses", Test_Restart);
	Tests_Run("The website's answer", Test_Answer);
	Tests_Run("Old and broken lines", Test_Lines);
	DeleteFile(s_sPath);
	Tests_End();
}

void Test_ThisRun()
{
	DeleteFile(s_sPath);
	Keep_Load(s_sPath);
	KeptUse use;
	Keep_Add("server:1", PLAYER_A, "Item_Nuke");
	AssertFalse("it is not left over", Keep_IsLeft("server:1"));
	AssertFalse("nothing to give back", Keep_NextLeft(PLAYER_A, use));
}

void Test_Restart()
{
	DeleteFile(s_sPath);
	Keep_Load(s_sPath);
	Keep_Add("server:1", PLAYER_A, "Item_Nuke");
	Keep_Add("server:1", PLAYER_A, "Item_Nuke");
	Keep_Add("server:2", PLAYER_A, "Item_ThanosSnap");
	Keep_Add("server:3", PLAYER_B, "Item_CashPack");
	Keep_Drop("server:2");
	Keep_Drop("server:99");

	Keep_Load(s_sPath);
	KeptUse use;
	AssertTrue("the first use is left", Keep_IsLeft("server:1"));
	AssertFalse("the finished use is not", Keep_IsLeft("server:2"));
	AssertTrue("found for its player", Keep_NextLeft(PLAYER_A, use));
	AssertStrEq("its event", use.eventId, "server:1");
	AssertStrEq("its item", use.fn, "Item_Nuke");
	Keep_Drop(use.eventId);
	AssertFalse("given back once", Keep_NextLeft(PLAYER_A, use));

	Keep_Load(s_sPath);
	AssertFalse("not again after the next restart", Keep_NextLeft(PLAYER_A, use));
	AssertTrue("the other player's use waits", Keep_NextLeft(PLAYER_B, use));
	AssertStrEq("with its item", use.fn, "Item_CashPack");
}

void Test_Answer()
{
	DeleteFile(s_sPath);
	Keep_Load(s_sPath);
	Keep_Add("server:1", PLAYER_A, "Item_Nuke");
	Keep_Add("server:2", PLAYER_A, "Item_Nuke");
	Keep_Add("server:3", PLAYER_A, "Item_CashPack");
	Keep_Add("server:4", PLAYER_A, "Item_CashPack");
	Keep_Add("server:5", PLAYER_A, "Item_EncoreTicket");
	Keep_OnAnswer("server:1", true, true);
	Keep_OnAnswer("server:2", true, false);
	Keep_OnAnswer("server:3", false, true);
	Keep_OnAnswer("server:4", false, false);
	Keep_OnAnswer("server:5", true, true);
	Keep_Drop("server:5"); // it happened

	Keep_Load(s_sPath);
	AssertTrue("paid, and still falling: left", Keep_IsLeft("server:1"));
	AssertFalse("started, but refused: nothing was paid", Keep_IsLeft("server:2"));
	AssertFalse("waited, and its effect runs now", Keep_IsLeft("server:3"));
	AssertFalse("waited, and refused", Keep_IsLeft("server:4"));
	AssertFalse("paid, and it happened", Keep_IsLeft("server:5"));
}

void Test_Lines()
{
	File file = OpenFile(s_sPath, "w");
	file.WriteLine("server:1 %s %d Item_Nuke", PLAYER_A, GetTime() - KEEP_SECONDS);
	file.WriteLine("server:2 %s", PLAYER_A);
	file.WriteLine("");
	file.WriteLine("server:3 %s %d Item_Nuke", PLAYER_B, GetTime() - KEEP_SECONDS + 60);
	delete file;
	Keep_Load(s_sPath);
	KeptUse use;
	AssertFalse("a day old, and cut off", Keep_NextLeft(PLAYER_A, use));
	AssertTrue("a minute less than a day", Keep_NextLeft(PLAYER_B, use));
}