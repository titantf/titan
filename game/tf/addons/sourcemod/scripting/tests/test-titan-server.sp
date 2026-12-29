// Tests of titan-server's pure decisions (titan-server/pure.sp): when the
// welcome window opens on join, and which weapons nobody holds; the server
// name and sv_tags (titan-server/names.sp, #982); why a joining player was
// dropped and what they are told (#1584); what outdated content does (#1442);
// how long the process has run and how the last one ended (#412). Run by
// `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-server/pure.sp"
#include "../titan-server/join-pure.sp"
#include "../titan-server/reserved-pure.sp"
#include "../titan-server/names.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-server",
	author = "Titan",
	description = "SourceMod tests of titan-server/pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-server");
	Tests_Run("Join_ShouldWelcome first spawn", Test_WelcomeFirstSpawn);
	Tests_Run("Join_ShouldWelcome once per connection", Test_WelcomeOnce);
	Tests_Run("Join_ShouldWelcome not for bots", Test_WelcomeNoBots);
	Tests_Run("Join_ShouldWelcome after the class menu", Test_WelcomeAfterClass);
	Tests_Run("Join_ShouldWelcome turned off", Test_WelcomeOff);
	Tests_Run("Join_WaveRuns only in a wave", Test_WelcomeNotInWave);
	Tests_Run("Join_ForcedTeam only red or blue", Test_ForcedTeam);
	Tests_Run("Join_ModeTeam The Hidden joins RED", Test_ModeTeam);
	Tests_Run("Fixes_IsOrphanWeapon left in the world", Test_OrphanWeapon);
	Tests_Run("Fixes_IsOrphanWeapon held or a disguise", Test_OrphanWeaponNot);
	Tests_Run("Fixes_RoundAllows before a round and between waves", Test_FixRound);
	Tests_Run("TeamGuard_NeedsRestore Gun Game kill flip and unknown lists", Test_TeamGuard);
	Tests_Run("PackWarn_Names one pack, more packs", Test_PackWarnNames);
	Tests_Run("PackWarn_Step an outdated join: warned once, off until updated", Test_PackWarnOutdated);
	Tests_Run("PackWarn_Step current, no launcher or no recent report: nothing", Test_PackWarnQuiet);
	Tests_Run("ContentOff_SoundPath the file of a sound", Test_ContentOffSoundPath);
	Tests_Run("Names_Format one format, the server's region", Test_NamesFormat);
	Tests_Run("Names_Split region and mode", Test_NamesSplit);
	Tests_Run("Names_CleanTags glued, repeated and sandbox tags", Test_NamesTags);
	Tests_Run("Tf2Update_RunHolds a run is not cut", Test_Tf2UpdateRun);
	Tests_Run("NetLimits_FitVelocity 3000 per axis, same direction", Test_NetVelocity);
	Tests_Run("NetLimits_FitRate, FitPitch and AmmoTooHigh", Test_NetRateAmmo);
	Tests_Run("JoinHelp_Why each kind of drop", Test_JoinHelpWhy);
	Tests_Run("JoinHelp_FailsAgain only when a plain retry fails", Test_JoinHelpFailsAgain);
	Tests_Run("JoinHelp_TriesMirror one time, for a missing map", Test_JoinHelpTriesMirror);
	Tests_Run("JoinHelp_AddressKey is steady and hides the address", Test_JoinHelpAddressKey);
	Tests_Run("JoinHelp_Message fits the engine's text", Test_JoinHelpMessage);
	Tests_Run("Door_IsOn from the start to the end", Test_DoorIsOn);
	Tests_Run("Door_MinutesLeft rounds up", Test_DoorMinutesLeft);
	Tests_Run("Content_IsVoiceLine only the vo folder", Test_VoiceLine);
	Tests_Run("Broadcast_HexDigits only whole colour tags", Test_HexDigits);
	Tests_Run("IdleName_CanJoin one named bot, 8 bots at most", Test_IdleNameCanJoin);
	Tests_Run("SteamId64_Account a SteamID64 or nothing", Test_SteamId64Account);
	Tests_Run("FarmTarget_MayStay only on a fresh yes", Test_FarmTargetMayStay);
	Tests_Run("FarmTarget_HasRoom never the last slots", Test_FarmTargetHasRoom);
	Tests_Run("Reserved_IsOpen members and staff fill the kept slots first", Test_ReservedIsOpen);
	Tests_Run("Reserved_IsStale a member joins or leaves", Test_ReservedIsStale);
	Tests_Run("Process_ParseExit clean, crash, anything else", Test_ParseExit);
	Tests_Run("Process_Uptime from Linux's own numbers", Test_ProcessUptime);
	Tests_End();
}

void Test_ParseExit()
{
	int at;
	bool clean;
	AssertTrue("a planned stop", Process_ParseExit("1798071829 clean\n", at, clean));
	AssertTrue("its time", at == 1798071829);
	AssertTrue("is clean", clean);
	AssertTrue("a crash", Process_ParseExit("1798071830 crash", at, clean));
	AssertTrue("the crash's time", at == 1798071830);
	AssertFalse("is not clean", clean);
	AssertFalse("empty", Process_ParseExit("", at, clean));
	AssertTrue("no time left behind", at == 0);
	AssertFalse("another word", Process_ParseExit("1798071829 hang", at, clean));
	AssertFalse("no time", Process_ParseExit("clean", at, clean));
	AssertFalse("time is not a number", Process_ParseExit("179x clean", at, clean));
	AssertFalse("a third word", Process_ParseExit("1798071829 clean now", at, clean));
}

void Test_ProcessUptime()
{
	AssertTrue("a live server", Process_Uptime("1665834 (srcds_linux) S 1 1665834 1665834 34816 1665834 4194560 3253065 3953 0 0 323376 24971 0 2 20 0 25 0 45778581 1698693120 340632\n", "486658.75 1868448.24\n") == 28873);
	AssertTrue("spaces and brackets in the name", Process_Uptime("7 (a b) c) S 1 7 7 0 7 0 0 0 0 0 0 0 0 2 20 0 25 0 45778581 1 1", "486658.75 1.0") == 28873);
	AssertTrue("machine up for a year", Process_Uptime("7 (s) S 1 7 7 0 7 0 0 0 0 0 0 0 0 2 20 0 25 0 3153600099 1 1", "31536060.00 1.0") == 60);
	AssertTrue("just started", Process_Uptime("7 (s) S 1 7 7 0 7 0 0 0 0 0 0 0 0 2 20 0 25 0 5 1 1", "0.09 0.01") == 0);
	AssertTrue("cut short", Process_Uptime("7 (s) S 1 7", "486658.75 1.0") == -1);
	AssertTrue("empty", Process_Uptime("", "") == -1);
}

void Test_IdleNameCanJoin()
{
	AssertTrue("one player and 7 bots", IdleName_CanJoin(false, 7, 24, 30));
	AssertTrue("8 bots, it takes the place of one", IdleName_CanJoin(false, 8, 23, 30));
	AssertTrue("a match of players only", IdleName_CanJoin(false, 0, 4, 3600));
	AssertFalse("it is here", IdleName_CanJoin(true, 7, 24, 3600));
	AssertFalse("a bot too many", IdleName_CanJoin(false, 9, 22, 3600));
	AssertFalse("the pile of #1864", IdleName_CanJoin(false, 28, 4, 3600));
	AssertFalse("too few free slots", IdleName_CanJoin(false, 0, 3, 3600));
	AssertFalse("just added", IdleName_CanJoin(false, 7, 24, 29));
}

void Test_SteamId64Account()
{
	AssertEq("the first account", SteamId64_Account("76561197960265729"), 1);
	AssertEq("a made-up account", SteamId64_Account("76561198000004321"), 39738593);
	AssertEq("not set: nobody is the target", SteamId64_Account(""), 0);
	AssertEq("too short", SteamId64_Account("7656119796026572"), 0);
	AssertEq("a letter in it", SteamId64_Account("7656119796026572x"), 0);
	AssertEq("another kind of id", SteamId64_Account("12345678901234567"), 0);
}

void Test_FarmTargetMayStay()
{
	AssertTrue("a yes just now", FarmTarget_MayStay(true, 0, 1));
	AssertTrue("two looks missed", FarmTarget_MayStay(true, 14, 3600));
	AssertFalse("the website is silent", FarmTarget_MayStay(true, 15, 3600));
	AssertFalse("trading needs the account", FarmTarget_MayStay(false, 0, 3600));
	AssertFalse("a no right after it joined", FarmTarget_MayStay(false, 0, 1));
	AssertTrue("it joined, no answer yet", FarmTarget_MayStay(false, -1, 14));
	AssertFalse("it joined, and there is no answer", FarmTarget_MayStay(false, -1, 15));
}

void Test_FarmTargetHasRoom()
{
	AssertTrue("an empty server", FarmTarget_HasRoom(false, 23, 2));
	AssertTrue("it stands, one slot more than the reserved ones", FarmTarget_HasRoom(true, 3, 2));
	AssertFalse("it stands, only the reserved ones are left", FarmTarget_HasRoom(true, 2, 2));
	AssertFalse("it comes in and would leave again soon", FarmTarget_HasRoom(false, 4, 2));
	AssertTrue("it comes in with room", FarmTarget_HasRoom(false, 5, 2));
	AssertFalse("full, none reserved", FarmTarget_HasRoom(true, 0, 0));
	AssertFalse("none kept, the last one is for a player", FarmTarget_HasRoom(true, 1, 0));
	AssertTrue("none kept, two are free", FarmTarget_HasRoom(true, 2, 0));
}

void Test_ReservedIsOpen()
{
	AssertEq("nobody of them here", Reserved_Left(2, 0), 2);
	AssertEq("one of them", Reserved_Left(2, 1), 1);
	AssertEq("more of them than slots", Reserved_Left(2, 5), 0);
	AssertEq("turned off", Reserved_Left(0, 3), 0);
	AssertFalse("MvM, 9 of 10, no member among them", Reserved_IsOpen(9, 10, Reserved_Left(1, 0)));
	AssertTrue("MvM, 9 of 10, one member among them", Reserved_IsOpen(9, 10, Reserved_Left(1, 1)));
	AssertTrue("MvM, 9 of 10, four members among them", Reserved_IsOpen(9, 10, Reserved_Left(1, 4)));
	AssertTrue("MvM, 8 of 10, no member among them", Reserved_IsOpen(8, 10, Reserved_Left(1, 0)));
	AssertFalse("32 slots, 30 on, no member", Reserved_IsOpen(30, 32, Reserved_Left(2, 0)));
	AssertTrue("32 slots, 30 on, one member", Reserved_IsOpen(30, 32, Reserved_Left(2, 1)));
	AssertFalse("32 slots, 31 on, one member", Reserved_IsOpen(31, 32, Reserved_Left(2, 1)));
	AssertTrue("32 slots, 31 on, two members", Reserved_IsOpen(31, 32, Reserved_Left(2, 2)));
	AssertFalse("the member left: kept again for the next one", Reserved_IsOpen(9, 10, Reserved_Left(1, 0)));
}

void Test_ReservedIsStale()
{
	AssertTrue("a member joined", Reserved_IsStale(Reserved_Left(1, 0), Reserved_Left(1, 1)));
	AssertTrue("the member left", Reserved_IsStale(Reserved_Left(1, 1), Reserved_Left(1, 0)));
	AssertFalse("a second member changes nothing", Reserved_IsStale(Reserved_Left(1, 1), Reserved_Left(1, 2)));
	AssertFalse("nothing was sent yet", Reserved_IsStale(-1, 1));
}

void Test_HexDigits()
{
	AssertTrue("a colour", Broadcast_HexDigits("{#DB9E1C}Team Captain") == 6);
	AssertTrue("small letters", Broadcast_HexDigits("{#db9e1c}") == 6);
	AssertTrue("with its strength", Broadcast_HexDigits("{#DB9E1C80}x") == 8);
	AssertTrue("seven digits", Broadcast_HexDigits("{#DB9E1C8}") == 0);
	AssertTrue("nine digits", Broadcast_HexDigits("{#DB9E1C800}") == 0);
	AssertTrue("no hex", Broadcast_HexDigits("{#DB9E1G}") == 0);
	AssertTrue("not closed", Broadcast_HexDigits("{#DB9E1C") == 0);
	AssertTrue("a colour name", Broadcast_HexDigits("{titanpink}") == 0);
	AssertTrue("empty", Broadcast_HexDigits("") == 0);
}

void Test_VoiceLine()
{
	AssertTrue("a stock line", Content_IsVoiceLine("vo/medic_medic01.mp3"));
	AssertTrue("any case", Content_IsVoiceLine("VO/Medic_medic01.mp3"));
	AssertFalse("another folder", Content_IsVoiceLine("ui/vote_started.wav"));
	AssertFalse("vo deeper in the path", Content_IsVoiceLine("titan2.1/vo/1.mp3"));
	AssertFalse("a name that starts with vo", Content_IsVoiceLine("vote/yes.wav"));
	AssertFalse("empty", Content_IsVoiceLine(""));
}

void Test_NetVelocity()
{
	float normal[3] = { 1200.0, -300.0, 3000.0 };
	AssertFalse("fits: untouched", NetLimits_FitVelocity(normal));
	AssertTrue("still the same", normal[0] == 1200.0 && normal[1] == -300.0 && normal[2] == 3000.0);
	float pipe[3] = { -12000.0, 6000.0, 0.0 };
	AssertTrue("a pipe of a Machine Attacks robot", NetLimits_FitVelocity(pipe));
	AssertTrue("largest axis inside the limit", pipe[0] >= -3000.0 && pipe[0] < -2998.0);
	AssertTrue("half of it on the other axis, as before", FloatAbs(pipe[0] + 2.0 * pipe[1]) < 0.1);
	AssertTrue("no speed added", pipe[2] == 0.0);
}

void Test_NetRateAmmo()
{
	AssertTrue("instant reload", NetLimits_FitRate(80000.0) == 12.0);
	AssertTrue("backwards", NetLimits_FitRate(-50.0) == -4.0);
	AssertTrue("normal", NetLimits_FitRate(1.5) == 1.5);
	AssertTrue("looks 1 degree up", NetLimits_FitPitch(359.0) == -1.0);
	AssertTrue("looks down", NetLimits_FitPitch(45.0) == 45.0);
	AssertTrue("too far up", NetLimits_FitPitch(-100.0) == -90.0);
	AssertFalse("a clip of 500 can be sent", NetLimits_AmmoTooHigh(true, 500, 2000));
	AssertTrue("a clip of 5000", NetLimits_AmmoTooHigh(true, 5000, 32));
	AssertTrue("no clip, 400000 in the pool", NetLimits_AmmoTooHigh(false, -1, 400000));
	AssertTrue("a clip number beside the pool", NetLimits_AmmoTooHigh(false, 0, 564));
	AssertFalse("both small", NetLimits_AmmoTooHigh(true, 6, 32));
}

void AssertDrop(const char[] what, JoinDrop why, const char[] expected)
{
	char label[16];
	JoinHelp_Label(why, label, sizeof(label));
	AssertStrEq(what, label, expected);
}

void Test_JoinHelpWhy()
{
	AssertDrop("no map, downloads off", JoinHelp_Why("Map is missing", "0", "all", 6), "download_off");
	AssertDrop("no map, filter none", JoinHelp_Why("Map is missing", "1", "none", 6), "download_off");
	AssertDrop("no map, settings not known", JoinHelp_Why("Map is missing", "?", "?", 6), "map_missing");
	AssertDrop("no map, downloads on", JoinHelp_Why("Map is missing", "1", "all", 40), "map_missing");
	AssertDrop("another file", JoinHelp_Why("Client's map differs from the server's", "1", "all", 7), "map_differs");
	AssertDrop("a broken file (#2286)", JoinHelp_Why("Bad map", "?", "?", 5), "map_differs");
	AssertDrop("silent", JoinHelp_Why("timed out", "1", "all", 341), "timed_out");
	AssertDrop("left after a minute", JoinHelp_Why("Disconnect by user.", "1", "all", 60), "long_wait");
	AssertDrop("left sooner", JoinHelp_Why("Disconnect by user.", "0", "all", 59), "left");
	AssertDrop("a kick", JoinHelp_Why("Kicked by Console", "1", "all", 5), "other");
}

void Test_JoinHelpFailsAgain()
{
	AssertTrue("missing at once", JoinHelp_FailsAgain(JoinDrop_MapMissing, 39));
	AssertFalse("missing after a download", JoinHelp_FailsAgain(JoinDrop_MapMissing, 40));
	AssertTrue("downloads off", JoinHelp_FailsAgain(JoinDrop_DownloadOff, 40));
	AssertTrue("another file", JoinHelp_FailsAgain(JoinDrop_MapDiffers, 40));
	AssertFalse("timed out", JoinHelp_FailsAgain(JoinDrop_TimedOut, 5));
	AssertFalse("left", JoinHelp_FailsAgain(JoinDrop_Left, 5));
	AssertFalse("left after a long wait", JoinHelp_FailsAgain(JoinDrop_LongWait, 90));
	AssertFalse("other", JoinHelp_FailsAgain(JoinDrop_Other, 5));
}

void Test_JoinHelpTriesMirror()
{
	AssertTrue("missing", JoinHelp_TriesMirror(JoinDrop_MapMissing, false));
	AssertFalse("missing from the mirror too", JoinHelp_TriesMirror(JoinDrop_MapMissing, true));
	AssertFalse("downloads off", JoinHelp_TriesMirror(JoinDrop_DownloadOff, false));
	AssertFalse("another file", JoinHelp_TriesMirror(JoinDrop_MapDiffers, false));
	AssertFalse("left", JoinHelp_TriesMirror(JoinDrop_Left, false));
}

void Test_JoinHelpAddressKey()
{
	char one[16], again[16], other[16];
	JoinHelp_AddressKey("a", one, sizeof(one));
	AssertTrue("known value of FNV-1a", StrEqual(one, "e40c292c"));
	JoinHelp_AddressKey("192.0.2.1", one, sizeof(one));
	JoinHelp_AddressKey("192.0.2.1", again, sizeof(again));
	JoinHelp_AddressKey("192.0.2.2", other, sizeof(other));
	AssertTrue("same address", StrEqual(one, again));
	AssertFalse("another address", StrEqual(one, other));
	AssertTrue("fits", strlen(one) == 8);
}

void Test_JoinHelpMessage()
{
	char message[256];
	JoinHelp_Message(JoinDrop_MapMissing, "mvm_x", message, sizeof(message));
	AssertTrue("missing", strlen(message) < JOINHELP_MESSAGE);
	JoinHelp_Message(JoinDrop_DownloadOff, "mvm_x", message, sizeof(message));
	AssertTrue("downloads off", strlen(message) < JOINHELP_MESSAGE);
	JoinHelp_Message(JoinDrop_MapDiffers, "mvm_a_map_name_of_28_letters", message, sizeof(message));
	AssertTrue("another file, long name", strlen(message) < JOINHELP_MESSAGE);
	AssertTrue("names the file", StrContains(message, "mvm_a_map_name_of_28_letters.bsp") != -1);
}

void Test_Tf2UpdateRun()
{
	AssertFalse("no run: the deadline stands", Tf2Update_RunHolds(false, false, 0));
	AssertTrue("before the deadline", Tf2Update_RunHolds(true, false, -600));
	AssertTrue("a wave at the deadline", Tf2Update_RunHolds(true, true, 0));
	AssertTrue("between two waves at the deadline", Tf2Update_RunHolds(true, false, 0));
	AssertFalse("between two waves, 3 h late", Tf2Update_RunHolds(true, false, TF2UPDATE_RUN_WAIT));
	AssertTrue("a wave, 3 h late", Tf2Update_RunHolds(true, true, TF2UPDATE_RUN_WAIT));
	AssertFalse("4 h late", Tf2Update_RunHolds(true, true, TF2UPDATE_RUN_MAX));
}

void Test_OrphanWeapon()
{
	AssertTrue("no owner, no holder, no parent, solid box, drawn", Fixes_IsOrphanWeapon(-1, -1, -1, 2, 128));
	AssertTrue("solid vphysics, no effects", Fixes_IsOrphanWeapon(-1, -1, -1, 6, 0));
}

void Test_FixRound()
{
	AssertTrue("before a round", Fixes_RoundAllows(3, false));
	AssertTrue("before a round on a fresh MvM map", Fixes_RoundAllows(3, true));
	AssertTrue("MvM, between two waves", Fixes_RoundAllows(10, true));
	AssertFalse("between rounds of another mode", Fixes_RoundAllows(10, false));
	AssertFalse("a round runs", Fixes_RoundAllows(4, false));
	AssertFalse("a wave runs", Fixes_RoundAllows(4, true));
}

void Test_TeamGuard()
{
	AssertTrue("RED list, number flipped to BLU by the Gun Game script", TeamGuard_NeedsRestore(3, 2));
	AssertTrue("spectator list, number written back to RED", TeamGuard_NeedsRestore(2, 1));
	AssertFalse("number matches the list", TeamGuard_NeedsRestore(2, 2));
	AssertFalse("list not known yet (joining)", TeamGuard_NeedsRestore(3, -1));
	AssertTrue("FF2 boss swap: BLU lists every player claiming BLU", TeamGuard_OnNumberList(1, 1));
	AssertTrue("BLU list longer than its claimers (an old stuck entry)", TeamGuard_OnNumberList(1, 2));
	AssertFalse("Gun Game flip: BLU list one short of its claimers", TeamGuard_OnNumberList(4, 3));
}

void Test_OrphanWeaponNot()
{
	AssertFalse("owned by a player", Fixes_IsOrphanWeapon(5, 5, 5, 0, 129));
	AssertFalse("holder set, owner entity gone", Fixes_IsOrphanWeapon(-1, 5, -1, 2, 0));
	AssertFalse("parented", Fixes_IsOrphanWeapon(-1, -1, 7, 2, 0));
	AssertFalse("Spy disguise weapon (not solid, not drawn)", Fixes_IsOrphanWeapon(-1, -1, -1, 0, 176));
	AssertFalse("not solid", Fixes_IsOrphanWeapon(-1, -1, -1, 0, 0));
	AssertFalse("not drawn", Fixes_IsOrphanWeapon(-1, -1, -1, 2, 32));
}

void Test_WelcomeFirstSpawn()
{
	AssertTrue("RED, class, alive", Join_ShouldWelcome(true, true, 42, 0, 2, 1, true));
	AssertTrue("BLU, class, alive", Join_ShouldWelcome(true, true, 42, 0, 3, 9, true));
}

void Test_WelcomeOnce()
{
	AssertFalse("same userid again (respawn, map change)", Join_ShouldWelcome(true, true, 42, 42, 2, 1, true));
	AssertTrue("new userid in the slot (reconnect)", Join_ShouldWelcome(true, true, 43, 42, 2, 1, true));
	AssertFalse("no userid", Join_ShouldWelcome(true, true, 0, 0, 2, 1, true));
}

void Test_WelcomeNoBots()
{
	AssertFalse("bot, SourceTV or replay", Join_ShouldWelcome(true, false, 42, 0, 2, 1, true));
}

void Test_WelcomeAfterClass()
{
	AssertFalse("unassigned", Join_ShouldWelcome(true, true, 42, 0, 0, 1, true));
	AssertFalse("spectator", Join_ShouldWelcome(true, true, 42, 0, 1, 1, true));
	AssertFalse("no class yet (class menu open)", Join_ShouldWelcome(true, true, 42, 0, 2, 0, true));
	AssertFalse("dead", Join_ShouldWelcome(true, true, 42, 0, 2, 1, false));
}

void Test_WelcomeNotInWave()
{
	AssertTrue("a wave is on", Join_WaveRuns(true, FIX_ROUND_RUNNING));
	AssertFalse("the setup before a wave", Join_WaveRuns(true, FIX_ROUND_BETWEEN));
	AssertFalse("before the round", Join_WaveRuns(true, FIX_ROUND_PREROUND));
	AssertFalse("a round of another mode", Join_WaveRuns(false, FIX_ROUND_RUNNING));
}

void Test_ForcedTeam()
{
	AssertEq("boss map", Join_ForcedTeam("red"), JOIN_TEAM_RED);
	AssertEq("blue", Join_ForcedTeam("blue"), JOIN_TEAM_BLUE);
	AssertEq("TF2's default", Join_ForcedTeam("any"), 0);
	AssertEq("empty", Join_ForcedTeam(""), 0);
}

void Test_ModeTeam()
{
	AssertEq("The Hidden", Join_ModeTeam("The Hidden"), JOIN_TEAM_RED);
	AssertEq("The Hunted", Join_ModeTeam("The Hunted"), 0);
	AssertEq("no server type", Join_ModeTeam(""), 0);
}

void Test_WelcomeOff()
{
	AssertFalse("titan_join_welcome 0", Join_ShouldWelcome(false, true, 42, 0, 2, 1, true));
}

void Test_PackWarnNames()
{
	char names[128];
	PackWarn_Names("Titan Maps", 1, names, sizeof(names));
	AssertStrEq("one pack", names, "Titan Maps");
	PackWarn_Names("Titan Maps", 3, names, sizeof(names));
	AssertStrEq("three packs", names, "Titan Maps and 2 more");
}

void Test_PackWarnOutdated()
{
	AssertTrue("outdated, content still on", PackWarn_Step(1, false, false) == PackStep_Warn);
	AssertTrue("outdated, content off since the first answer", PackWarn_Step(3, true, false) == PackStep_Warn);
	AssertTrue("told already", PackWarn_Step(3, true, true) == PackStep_None);
	AssertTrue("updated: on again", PackWarn_Step(0, true, true) == PackStep_On);
	AssertTrue("updated before the line", PackWarn_Step(0, true, false) == PackStep_On);
	AssertTrue("launcher signed out: on again", PackWarn_Step(PACKS_NO_REPORT, true, true) == PackStep_On);
}

void Test_PackWarnQuiet()
{
	AssertTrue("up to date", PackWarn_Step(0, false, false) == PackStep_Current);
	AssertTrue("no launcher or no recent report", PackWarn_Step(PACKS_NO_REPORT, false, false) == PackStep_None);
}

void Test_ContentOffSoundPath()
{
	char path[PLATFORM_MAX_PATH];
	ContentOff_SoundPath("Titan2.1/Content/horn.mp3", path, sizeof(path));
	AssertStrEq("plain", path, "sound/Titan2.1/Content/horn.mp3");
	ContentOff_SoundPath("*#mstr/horn.mp3", path, sizeof(path));
	AssertStrEq("play flags in front", path, "sound/mstr/horn.mp3");
	ContentOff_SoundPath(")mstr\\horn.mp3", path, sizeof(path));
	AssertStrEq("backslash", path, "sound/mstr/horn.mp3");
}

void Test_NamesFormat()
{
	char name[256];
	Names_Format("titan.tf HK - Turbine x1000", "US", name, sizeof(name));
	AssertStrEq("map config region swapped for the server's", name, "titan.tf US | Turbine x1000");
	Names_Format("titan.tf US | x1000", "VA", name, sizeof(name));
	AssertStrEq("place code (titan_place, #1138) over the region", name, "titan.tf VA | x1000");
	Names_Format("titan.tf HK | Paint Can x1000", "", name, sizeof(name));
	AssertStrEq("no region known: the name's own", name, "titan.tf HK | Paint Can x1000");
	Names_Format("titan.tf EU | x1000", "EU", name, sizeof(name));
	AssertStrEq("already right", name, "titan.tf EU | x1000");
	Names_Format("titan.tf HK 2 - Machine Attacks", "HK 2", name, sizeof(name));
	AssertStrEq("two-word region", name, "titan.tf HK 2 | Machine Attacks");
	Names_Format("titan.tf | Test Server", "", name, sizeof(name));
	AssertStrEq("no region at all", name, "titan.tf | Test Server");
	Names_Format("titan.tf | Test Server", "SG", name, sizeof(name));
	AssertStrEq("region added", name, "titan.tf SG | Test Server");
	Names_Format("titan.tf | Idle", "HK", name, sizeof(name));
	AssertStrEq("idle server (#1530)", name, "titan.tf HK | Idle");
	Names_Format("titan.tf HK - Explore and Adventure - Day 2", "US", name, sizeof(name));
	AssertStrEq("dash inside the mode stays", name, "titan.tf US | Explore and Adventure - Day 2");
	Names_Format("Some other server", "US", name, sizeof(name));
	AssertStrEq("not ours: untouched", name, "Some other server");
}

void Test_NamesSplit()
{
	char region[16], mode[192];
	AssertTrue("titan.tf name", Names_Split("titan.tf US | x1000", region, sizeof(region), mode, sizeof(mode)));
	AssertStrEq("region", region, "US");
	AssertStrEq("mode", mode, "x1000");
	Names_Split("titan.tf Experiment 042 - Upward", region, sizeof(region), mode, sizeof(mode));
	AssertStrEq("long first part is no region", region, "");
	AssertStrEq("whole rest is the mode", mode, "Experiment 042 - Upward");
	AssertFalse("other brand", Names_Split("Other | x1000", region, sizeof(region), mode, sizeof(mode)));
}

void Test_NamesTags()
{
	char tags[256];
	Names_CleanTags("increased_maxplayerstitan,24/7,fast", false, tags, sizeof(tags));
	AssertStrEq("glued tags split", tags, "increased_maxplayers,titan,24/7,fast");
	Names_CleanTags("titan,24/7,titan, fast,,TITAN", false, tags, sizeof(tags));
	AssertStrEq("each tag once", tags, "titan,24/7,fast");
	Names_CleanTags("titan,SandBox_Addons,fast", false, tags, sizeof(tags));
	AssertStrEq("sandbox tag off a sandbox map", tags, "titan,fast");
	Names_CleanTags("titan,SandBox_Addons,fast", true, tags, sizeof(tags));
	AssertStrEq("sandbox tag on a sandbox map", tags, "titan,SandBox_Addons,fast");
	Names_CleanTags("breakfast,titan", false, tags, sizeof(tags));
	AssertStrEq("unknown tags stay whole", tags, "breakfast,titan");
}

void Test_DoorIsOn()
{
	AssertFalse("no event", Door_IsOn(1000, 0, 0));
	AssertFalse("before the start", Door_IsOn(999, 1000, 1600));
	AssertTrue("at the start", Door_IsOn(1000, 1000, 1600));
	AssertTrue("last second", Door_IsOn(1599, 1000, 1600));
	AssertFalse("at the end", Door_IsOn(1600, 1000, 1600));
}

void Test_DoorMinutesLeft()
{
	AssertTrue("whole minutes", Door_MinutesLeft(1000, 1600) == 10);
	AssertTrue("a started minute counts", Door_MinutesLeft(1001, 1600) == 10);
	AssertTrue("last second", Door_MinutesLeft(1599, 1600) == 1);
	AssertTrue("over", Door_MinutesLeft(1600, 1600) == 0 && Door_MinutesLeft(2000, 1600) == 0);
}
