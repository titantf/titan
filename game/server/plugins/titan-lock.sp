// titan-lock: keeps an open test server locked down, whatever other plugins or map configs set
// (game/server/README.md "Lock-down").
//
// titan-server sets sv_allowupload 1, sv_allowdownload 1 and sv_allow_point_servercommand
// "always" on every map, which suits production but not a server with no join password that
// loads community maps from FastDL. This plugin hooks the cvars and puts them straight back:
//   sv_cheats 0                              no cheats
//   sv_allowupload 0                         no sprays or other player uploads
//   sv_allowdownload 0                       no file transfer from the game server (FastDL only)
//   sv_allow_point_servercommand disallow    maps cannot run console commands
// Each change it undoes is logged once per map. setup.sh loads it when TITAN_LOCK=1 (default).
//
// StAC watchdog (#995): StAC unloads itself when sv_cheats goes on and stays unloaded after this
// plugin turns it back off. A few seconds after an sv_cheats change, and once each map, this loads
// StAC again when its file is there, sv_cheats is 0 and it is not running, and logs that it did.
// StAC logs "loaded" before it can still fail, so this looks once more and logs when it does not run
// (#6449). game/server/stac-watch.py tells staff; it knows both lines by their text.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/version>

public Plugin myinfo =
{
	name = "Titan Lock",
	author = "Titan",
	description = "Holds cheats, uploads, server downloads and map server commands off",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

#define LOCKS 4
static const char g_sName[LOCKS][] = { "sv_cheats", "sv_allowupload", "sv_allowdownload", "sv_allow_point_servercommand" };
static const char g_sValue[LOCKS][] = { "0", "0", "0", "disallow" };
ConVar g_cv[LOCKS];
bool g_bLogged[LOCKS];

public void OnPluginStart()
{
	for (int i = 0; i < LOCKS; i++)
	{
		g_cv[i] = FindConVar(g_sName[i]);
		if (g_cv[i] == null)
		{
			LogError("cvar %s not found", g_sName[i]);
			continue;
		}
		g_cv[i].AddChangeHook(OnLockedChanged);
	}
	Enforce();
}

public void OnMapStart()
{
	for (int i = 0; i < LOCKS; i++) g_bLogged[i] = false;
}

public void OnConfigsExecuted()
{
	Enforce();
	CreateTimer(1.0, Timer_Enforce, _, TIMER_FLAG_NO_MAPCHANGE);   // after other plugins' OnConfigsExecuted
	CreateTimer(10.0, Timer_StacCheck, _, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_StacCheck(Handle timer)
{
	StacCheck();
	return Plugin_Stop;
}

// StAC should run but does not.
bool StacDown()
{
	if (g_cv[0] != null && g_cv[0].BoolValue) return false;   // StAC would only unload again
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), "plugins/stac.smx");
	if (!FileExists(path)) return false;
	Handle pl = FindPluginByFile("stac.smx");
	return pl == null || GetPluginStatus(pl) != Plugin_Running;
}

// Loads StAC again when it should run but does not (#995).
void StacCheck()
{
	if (!StacDown()) return;
	LogMessage("StAC is not running: loading it again");
	ServerCommand("sm plugins load stac");
	CreateTimer(5.0, Timer_StacStill, _, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_StacStill(Handle timer)
{
	if (StacDown()) LogMessage("StAC still does not run: this server has no anti-cheat");
	return Plugin_Stop;
}

public Action Timer_Enforce(Handle timer)
{
	Enforce();
	return Plugin_Stop;
}

public void OnLockedChanged(ConVar cv, const char[] oldValue, const char[] newValue)
{
	for (int i = 0; i < LOCKS; i++)
	{
		if (cv == g_cv[i] && !StrEqual(newValue, g_sValue[i], false))
		{
			if (!g_bLogged[i])
			{
				LogMessage("%s was set to \"%s\": back to \"%s\"", g_sName[i], newValue, g_sValue[i]);
				g_bLogged[i] = true;
			}
			RequestFrame(Frame_Enforce);   // not inside the change callback
			if (i == 0) CreateTimer(5.0, Timer_StacCheck, _, TIMER_FLAG_NO_MAPCHANGE);   // after StAC's own unload
			return;
		}
	}
}

public void Frame_Enforce(any unused)
{
	Enforce();
}

void Enforce()
{
	char cur[32];
	for (int i = 0; i < LOCKS; i++)
	{
		if (g_cv[i] == null) continue;
		g_cv[i].GetString(cur, sizeof(cur));
		if (!StrEqual(cur, g_sValue[i], false)) g_cv[i].SetString(g_sValue[i], true);
	}
}
