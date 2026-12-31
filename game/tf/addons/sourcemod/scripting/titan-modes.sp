// titan-modes: which third-party game mode runs on this map, and which of its
// events, forwards, commands and map outputs count as which contract objective
// (titantf/titan#669).
//
// Every mode is one file in configs/titan/modes: how to detect it
// (`sm_servertype`, its plugin, its map prefix), the standard LAW objectives
// that can progress in it, and its own objectives with where they come from.
// The website reads the same files (scripts/game/gen-modes.ts). The folder is
// read again on every map, so a new mode is a new file.
//
// Objectives are reported through Law_Progress (titan-law), so contracts,
// challenges and missions count them like every other LAW code.
//
// Modules (titan-modes/*.sp): globals, names (what contracts see), parse (the
// ini files), report (natives and Law_Progress), sources (event, forward, command and output hooks),
// detect (which mode runs).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <titan/version>
#include <titan/common/mapname>
#include <titan/common/tag>
#include <titan/modes>

#undef REQUIRE_PLUGIN
#include <titan/law>

#include "titan-modes/globals.sp"
#include "titan-modes/names.sp"
#include "titan-modes/parse.sp"
#include "titan-modes/report.sp"
#include "titan-modes/sources.sp"
#include "titan-modes/detect.sp"

public Plugin myinfo =
{
	name = "Titan Modes",
	author = "Titan",
	description = "Detects the game mode and reports its events as contract objectives (configs/titan/modes)",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	Report_Register();
	MarkNativeAsOptional("FF2_GetBossIndex");
	MarkNativeAsOptional("FF2_GetBossTeam");
	RegPluginLibrary("titan-modes");
	return APLRes_Success;
}

public void OnPluginStart()
{
	Globals_Init();
	Sources_Init();
	Detect_Init();
}

public void OnMapStart()
{
	Sources_OnMapStart();
	Detect_OnMapStart();
}

public void OnMapEnd()
{
	Detect_OnMapEnd();
}

public void OnConfigsExecuted()
{
	Detect_OnConfigsExecuted();
}
