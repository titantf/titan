// Tests of the list of commands that make a run invalid (include/titan/cheat-commands.inc, #1831): each
// kind of cheat, a command that did nothing, the server's own configs, and SourceMod's admin menu.
// Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/cheat-commands>

#include "harness.sp"

public Plugin myinfo =
{
	name = "Titan tests: cheat commands",
	author = "Titan",
	description = "SourceMod tests of titan/cheat-commands.inc",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("cheat-commands");
	Tests_Run("the list", Test_List);
	Tests_Run("Cheat_Judge: each reason", Test_Reasons);
	Tests_Run("Cheat_Judge: did nothing", Test_Nothing);
	Tests_Run("Cheat_Judge: a setting", Test_Cvar);
	Tests_Run("Cheat_Judge: rate of fire and RTD", Test_ServerPlugins);
	Tests_Run("Cheat_Tells", Test_Tells);
	Tests_Run("Cheat_Check: no such command", Test_Check);
	Tests_Run("Cheat_FromLog", Test_Log);
	Tests_End();
}

void Test_List()
{
	char id[16], label[64], name[32];
	for (int i = 0; i < Cheat_Count(); i++)
	{
		Cheat_Command(i, name, sizeof(name));
		AssertTrue(name, strncmp(name, "sm_", 3) == 0 || strncmp(name, "tf_", 3) == 0);
	}
	for (int reason = CHEAT_CHEATS; reason <= CHEAT_COMMAND; reason++)
	{
		Cheat_Id(reason, id, sizeof(id));
		AssertEq(id, Cheat_OfId(id), reason);
		Cheat_Label(reason, label, sizeof(label));
		AssertTrue(id, label[0] != '\0');
	}
	Cheat_Id(CHEAT_NONE, id, sizeof(id));
	AssertStrEq("no reason", id, "");
}

static void Judge_Is(const char[] command, bool person, int args, const char[] first, const char[] second, bool target, int want)
{
	AssertEq(command, Cheat_Judge(command, person, args, first, second, target), want);
}

void Test_Reasons()
{
	Judge_Is("sm_devcheats", true, 0, "", "", false, CHEAT_CHEATS);
	Judge_Is("sm_god", true, 2, "@me", "1", true, CHEAT_GOD);
	Judge_Is("sm_noclip", true, 1, "@me", "", true, CHEAT_NOCLIP);
	Judge_Is("sm_bring", true, 1, "somebody", "", true, CHEAT_TELEPORT);
	Judge_Is("sm_respawn", true, 1, "@red", "", true, CHEAT_RESPAWN);
	Judge_Is("sm_mvmboss", true, 0, "", "", false, CHEAT_SPAWNED);
	Judge_Is("sm_slay", true, 1, "@blue", "", true, CHEAT_COMMAND);
	Judge_Is("SM_SLAY", true, 1, "@blue", "", true, CHEAT_COMMAND);
	Judge_Is("sm_delweps", true, 0, "", "", false, CHEAT_COMMAND);
}

/** Also what another plugin tells itself, such as Set Cash. */
void Test_Nothing()
{
	Judge_Is("sm_god", true, 2, "@me", "0", true, CHEAT_NONE);
	Judge_Is("sm_god", true, 0, "", "", false, CHEAT_NONE);
	Judge_Is("sm_slay", true, 1, "nobody", "", false, CHEAT_NONE);
	Judge_Is("sm_slay", true, 0, "", "", false, CHEAT_NONE);
	Judge_Is("sm_setcash", true, 2, "@me", "5000", true, CHEAT_NONE);
	Judge_Is("sm_tf2x1000_enable", false, 0, "", "", false, CHEAT_NONE);
	Judge_Is("sm_tf2x1000_enable", true, 0, "", "", false, CHEAT_COMMAND);
	Judge_Is("sm_times", true, 0, "", "", false, CHEAT_NONE);
	Judge_Is("sm_spawnlegend", true, 1, "x", "", false, CHEAT_SPAWNED);
	Judge_Is("sm_despawnlegend", true, 0, "", "", false, CHEAT_NONE);
	Judge_Is("sm_validrun", true, 1, "x", "", false, CHEAT_NONE);
	Judge_Is("sm_warn", true, 2, "somebody", "x", true, CHEAT_NONE);
}

void Test_Cvar()
{
	Judge_Is("sm_cvar", true, 2, "tf_mvm_respec_limit", "9", false, CHEAT_COMMAND);
	Judge_Is("sm_cvar", true, 2, "sv_gravity", "200", false, CHEAT_COMMAND);
	Judge_Is("sm_cvar", true, 1, "sv_gravity", "", false, CHEAT_NONE);
	Judge_Is("sm_cvar", false, 2, "sv_gravity", "200", false, CHEAT_NONE);
	Judge_Is("sm_cvar", true, 2, "hostname", "x", false, CHEAT_NONE);
	Judge_Is("sm_cvar", true, 2, "titan_mvm_timer_rate", "0.2", false, CHEAT_NONE);
	Judge_Is("sm_resetcvar", true, 1, "sv_gravity", "", false, CHEAT_COMMAND);
}

/** Commands of plugins that are only on the servers (#5103). */
void Test_ServerPlugins()
{
	Judge_Is("sm_rof", true, 1, "5.0", "", false, CHEAT_COMMAND);
	Judge_Is("sm_rof", true, 2, "somebody", "5.0", true, CHEAT_COMMAND);
	Judge_Is("sm_rof", true, 2, "nobody", "5.0", false, CHEAT_NONE);
	Judge_Is("sm_rof", true, 0, "", "", false, CHEAT_NONE);
	Judge_Is("sm_ps", true, 1, "3", "", false, CHEAT_COMMAND);

	Judge_Is("sm_forcertd", true, 1, "@me", "", true, CHEAT_COMMAND);
	Judge_Is("sm_forcertd", true, 3, "somebody", "infiniteammo", true, CHEAT_COMMAND);
	Judge_Is("sm_forcertd", true, 2, "nobody", "godmode", false, CHEAT_NONE);
	Judge_Is("sm_forcertd", true, 0, "", "", false, CHEAT_NONE);
	// An RTD item (titan-consumables) runs it from the server console.
	Judge_Is("sm_forcertd", false, 2, "#12", "godmode", true, CHEAT_NONE);
	Judge_Is("sm_forcertd", false, 1, "#12", "", true, CHEAT_NONE);
	Judge_Is("sm_rcon", true, 3, "sm_forcertd", "@me", false, CHEAT_COMMAND);

	Judge_Is("sm_timertd", true, 2, "@me", "60", true, CHEAT_COMMAND);
	Judge_Is("sm_timertd", true, 1, "@me", "", true, CHEAT_NONE);
	Judge_Is("sm_rtd", true, 0, "", "", false, CHEAT_NONE);
	Judge_Is("sm_bhop_enabled", false, 2, "#12", "0", true, CHEAT_NONE); // !bhop of a player
	Judge_Is("sm_aot_side", false, 1, "blu", "", false, CHEAT_NONE);
	Judge_Is("sm_aot_side", true, 1, "blu", "", false, CHEAT_COMMAND);
}

static void Tells_Is(const char[] command, bool person, int args, const char[] first, const char[] second, bool target, bool want)
{
	AssertTrue(command, Cheat_Tells(command, person, args, first, second, target) == want);
}

/** What asks first although the list leaves it to its plugin (#1982). */
void Test_Tells()
{
	Tells_Is("sm_setcash", false, 2, "somebody", "5000", true, true);
	Tells_Is("sm_addcash", false, 2, "@humans", "500", true, false); // cash over time, every 10 s
	Tells_Is("sm_addcash", false, 2, "somebody", "500", true, true);
	Tells_Is("sm_addcash", true, 2, "@humans", "500", true, true);
	Tells_Is("sm_setcash", true, 2, "nobody", "5000", false, false);
	Tells_Is("sm_setcash", true, 1, "somebody", "", true, false);
	Tells_Is("sm_specialrobot", true, 1, "gold", "", false, true);
	Tells_Is("sm_specialrobot", true, 0, "", "", false, false);
	Tells_Is("sm_forcecontract", true, 1, "menu", "", false, false);
	Tells_Is("sm_sidequest", true, 1, "stop", "", false, false);
	Tells_Is("sm_sidequest", true, 1, "escort", "", false, true);
	Tells_Is("sm_startmission", true, 0, "", "", false, true);
	Tells_Is("sm_setmission", true, 0, "", "", false, false);
	Tells_Is("sm_cvar", true, 2, "sv_cheats", "1", false, true);
	Tells_Is("sm_cvar", true, 2, "sv_cheats", "0", false, false);
	Tells_Is("sm_cvar", false, 2, "sv_cheats", "1", false, false);
	Tells_Is("sm_rcon", true, 2, "host_timescale", "2", false, true);
	Tells_Is("sm_rcon", true, 2, "host_timescale", "1", false, false);
	Tells_Is("sm_kick", true, 2, "sv_cheats", "1", false, false);
	Tells_Is("tf_mvm_jump_to_wave", false, 1, "5", "", false, false);
}

/** A command whose plugin is not loaded does nothing, whoever types it. */
void Test_Check()
{
	AssertFalse("not loaded here", CommandExists("sm_mvmboss"));
	AssertEq("not loaded here", Cheat_Check(0, "sm_mvmboss", 0), CHEAT_NONE);
}

void Test_Log()
{
	AssertEq("slay", Cheat_FromLog("\"Admin<2><[U:1:1]><>\" slayed \"Player<3><[U:1:2]><>\""), CHEAT_COMMAND);
	AssertEq("noclip", Cheat_FromLog("\"Admin<2><[U:1:1]><>\" toggled noclip on \"Player<3><[U:1:2]><>\""), CHEAT_NOCLIP);
	AssertEq("a name is not read", Cheat_FromLog("\"slayed ignited<2><[U:1:1]><>\" kicked \"froze<3><[U:1:2]><>\""), CHEAT_NONE);
	AssertEq("a kick", Cheat_FromLog("\"Admin<2><[U:1:1]><>\" kicked \"Player<3><[U:1:2]><>\" (reason \"slapped\")"), CHEAT_NONE);
}
