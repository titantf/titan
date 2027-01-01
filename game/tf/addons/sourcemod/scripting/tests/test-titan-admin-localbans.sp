// Tests of the bans that only one server has, and of a lift on the website (#5086, titan-admin/localbans.sp). Run by
// `bun run game:test:sm`. The test server runs with sv_lan 1 and keeps no account ban, so the tests look at what
// SourceMod is asked to take away (its OnRemoveBan forward). The account is made up.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/common/hold-file>

#include "harness.sp"

#define BAN_FALLBACK_COMMAND "titan-admin-fallback"
#define IDENTITY "STEAM_0:1:1999999901"
#define STEAM_ID "76561201960265531"

bool g_bApi = true;
/** When the website lifted the ban of the account (0 = it did not). */
int g_iLifted;
char g_sPath[64];
/** The bans SourceMod was asked to take away since the case began, and the last of them. */
int g_iRemoved;
char g_sRemoved[64];
char g_sCommand[64];
int g_iFlags;

/** The two natives of titan-api that localbans.sp asks. */
int TitanAPI_Now()
{
	return GetTime();
}

bool TitanAPI_GetServerInt(const char[] path, int &value)
{
	strcopy(g_sPath, sizeof(g_sPath), path);
	value = g_iLifted;
	return g_iLifted != 0;
}

#include "../titan-admin/steamid.sp"
#include "../titan-admin/localbans.sp"

public Plugin myinfo =
{
	name = "Titan tests: local bans",
	author = "Titan",
	description = "SourceMod tests of titan-admin/localbans.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-admin-localbans");
	LocalBans_Init();
	CreateTimer(0.1, Timer_Run); // the forward below reaches this plugin once it is loaded
}

public Action Timer_Run(Handle timer)
{
	Tests_Run("a lift on the website takes the ban away", Test_Lifted);
	Tests_Run("a ban made after the lift stays", Test_After);
	Tests_Run("a ban nobody lifted stays", Test_NotLifted);
	Tests_Run("a ban that is not noted stays", Test_NotNoted);
	Tests_Run("the note outlives the plugin", Test_Reload);
	Tests_Run("a ban without an end", Test_Permanent);
	LocalBans_Forget(STEAM_ID);
	Tests_End();
	return Plugin_Stop;
}

public Action OnRemoveBan(const char[] identity, int flags, const char[] command, any source)
{
	g_iRemoved++;
	g_iFlags = flags;
	strcopy(g_sRemoved, sizeof(g_sRemoved), identity);
	strcopy(g_sCommand, sizeof(g_sCommand), command);
	return Plugin_Continue;
}

/** New website data, with this lift: how many bans went. */
static int Removed(int lifted)
{
	g_iLifted = lifted;
	g_iRemoved = 0;
	g_sPath[0] = '\0';
	LocalBans_OnBootstrap();
	return g_iRemoved;
}

static void Note(int minutes)
{
	LocalBans_Forget(STEAM_ID);
	LocalBans_Note(IDENTITY, minutes);
}

void Test_Lifted()
{
	Note(60);
	AssertEq("one ban went", Removed(GetTime() + 5), 1);
	AssertStrEq("asked for the account", g_sPath, "banlifts.accounts." ... STEAM_ID);
	AssertStrEq("the identity it was banned by", g_sRemoved, IDENTITY);
	AssertEq("an account ban", g_iFlags, BANFLAG_AUTHID);
	AssertStrEq("not taken for an unban by staff here", g_sCommand, BAN_FALLBACK_COMMAND);
	AssertEq("only once", Removed(GetTime() + 5), 0);
}

void Test_After()
{
	Note(60);
	AssertEq("no ban went", Removed(GetTime() - 5), 0);
	AssertEq("a later lift counts", Removed(GetTime() + 5), 1);
}

void Test_NotLifted()
{
	Note(60);
	AssertEq("no ban went", Removed(0), 0);
	AssertStrEq("asked for the account", g_sPath, "banlifts.accounts." ... STEAM_ID);
}

void Test_NotNoted()
{
	LocalBans_Forget(STEAM_ID);
	AssertEq("no ban went", Removed(GetTime() + 5), 0);
}

void Test_Reload()
{
	Note(60);
	LocalBans_Init();
	AssertEq("one ban went", Removed(GetTime() + 5), 1);
	LocalBans_Init();
	AssertEq("and its note", Removed(GetTime() + 5), 0);
}

void Test_Permanent()
{
	Note(0);
	LocalBans_Init();
	AssertEq("one ban went", Removed(GetTime() + 5), 1);
}
