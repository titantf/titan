// titan-livetest: the driver of the local live tests (docs/game/LIVE-TESTS.md).
// Test build only: scripts/game/live compiles and installs it next to the
// titan-* plugins on a local server; it is not in game/plugins.txt and never
// ships. Suites that need a plugin's internals live inside that plugin under
// `#if defined TITAN_LIVETEST` (e.g. titan-cosmetics/livetest.sp).
//
//   sm_titantest_boot   every plugin of configs/titan/livetest-plugins.txt is
//                       loaded and running; the runtime extensions run
//   sm_titantest_api    titan-api reaches the local API: state Online within
//                       90 s, clock synced (the harness then checks in the
//                       database that the server's events were applied)

#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/api>
#include <titan/test>
#include <titan/version>

#define API_WAIT_SECONDS 90

public Plugin myinfo =
{
	name = "Titan live tests",
	author = "Titan",
	description = "Driver of the local live tests (test build only)",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

int g_iApiWaited;

public void OnPluginStart()
{
	RegServerCmd("sm_titantest_boot", Command_Boot, "Live test: every titan plugin runs");
	RegServerCmd("sm_titantest_api", Command_Api, "Live test: titan-api round trip to the local API");
	PinBotClasses();
}

// The taunt suite needs one bot of each class. TF bots re-pick their class
// in the spawn room (Sniper and Spy bots kill themselves to switch), and the
// cvar that stops it is a cheat cvar that server.cfg cannot set. This server
// is local and test-only, so the flag is cleared here.
void PinBotClasses()
{
	ConVar cv = FindConVar("tf_bot_reevaluate_class_in_spawnroom");
	if (cv == null)
	{
		LogError("tf_bot_reevaluate_class_in_spawnroom not found; bots may switch class");
		return;
	}
	cv.Flags &= ~FCVAR_CHEAT;
	cv.SetInt(0);
}

/* ---------------------------------- boot ---------------------------------- */

public Action Command_Boot(int args)
{
	TitanTest_Begin("boot");
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), "configs/titan/livetest-plugins.txt");
	File file = OpenFile(path, "r");
	if (!TitanTest_Check(file != null, "plugin list readable"))
	{
		TitanTest_End();
		return Plugin_Handled;
	}
	char line[PLATFORM_MAX_PATH];
	int listed = 0;
	while (file.ReadLine(line, sizeof(line)))
	{
		TrimString(line);
		if (line[0] == '\0')
		{
			continue;
		}
		listed++;
		Handle plugin = FindPluginByFile(line);
		if (plugin == null)
		{
			TitanTest_Fail("not loaded", "%s runs", line);
			continue;
		}
		PluginStatus status = GetPluginStatus(plugin);
		if (status != Plugin_Running)
		{
			char reason[32];
			FormatEx(reason, sizeof(reason), "status %d", status);
			TitanTest_Fail(reason, "%s runs", line);
			continue;
		}
		TitanTest_Check(true, "%s runs", line);
	}
	delete file;
	TitanTest_Check(listed > 0, "plugin list is not empty");
	TitanTest_Check(LibraryExists(TITAN_API_LIBRARY), "titan-api library registered");
	static const char extensions[][] = { "rip.ext", "sdktools.ext", "sdkhooks.ext", "game.tf2.ext" };
	for (int i = 0; i < sizeof(extensions); i++)
	{
		TitanTest_Equal(GetExtensionFileStatus(extensions[i]), 1, "extension %s runs", extensions[i]);
	}
	TitanTest_End();
	return Plugin_Handled;
}

/* ----------------------------------- api ---------------------------------- */

public Action Command_Api(int args)
{
	TitanTest_Begin("api");
	if (!TitanTest_Check(LibraryExists(TITAN_API_LIBRARY), "titan-api library registered"))
	{
		TitanTest_End();
		return Plugin_Handled;
	}
	g_iApiWaited = 0;
	CreateTimer(1.0, Timer_WaitOnline, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Handled;
}

public Action Timer_WaitOnline(Handle timer)
{
	TitanApiState state = TitanAPI_GetState();
	if (state != TitanApi_Online && ++g_iApiWaited < API_WAIT_SECONDS)
	{
		return Plugin_Continue;
	}
	if (!TitanTest_Equal(view_as<int>(state), view_as<int>(TitanApi_Online), "titan-api is Online within %ds", API_WAIT_SECONDS))
	{
		TitanTest_End();
		return Plugin_Stop;
	}
	int skew = TitanAPI_Now() - GetTime();
	TitanTest_Check(skew >= -5 && skew <= 5, "API clock within 5 s of the server (skew %d s)", skew);
	TitanTest_End();
	return Plugin_Stop;
}
