// freerun: on Deathrun maps Death (the lone player on BLU) types !freerun and gives the runners a round
// without traps. The old titan plugin (myst, "Deathrun: Freerun", 1.0), ported to the SourceMod 1.12
// compiler with one fix (titantf/titan#4070): it only took Death's weapons away, so the buttons of the traps still worked
// while everybody read "Traps can no longer be activated." setup-addons.sh builds it into
// plugins/disabled/deathrun, map-cfg/deathrun/dr_.cfg loads it. The run timer (titan-deathrun, #4164) hears of a free run
// through the forward Freerun_OnStart().
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <titan/version>
#include <titan/common/tag>
#include <sdktools>
#include <tf2_stocks>

bool g_bRoundStarted;
bool g_bFreerun;
GlobalForward g_hOnStart; // Freerun_OnStart()

public Plugin myinfo =
{
	name        = "Deathrun: Freerun",
	author      = "myst",
	description = "Adds the ability for Death to activate a freerun.",
	version     = TITAN_VERSION,
	url         = ""
};

public void OnPluginStart()
{
	g_hOnStart = new GlobalForward("Freerun_OnStart", ET_Ignore);
	HookEvent("teamplay_round_start", Event_RoundOver, EventHookMode_PostNoCopy);
	HookEvent("arena_round_start", Event_RoundStart, EventHookMode_PostNoCopy);
	HookEvent("arena_win_panel", Event_RoundOver, EventHookMode_PostNoCopy);

	RegConsoleCmd("sm_fr", Command_Freerun, "Death on Deathrun: a round without traps.");
	// Not sm_free: that opens the free items and gems menu everywhere (titan-players/help.sp).
	RegConsoleCmd("sm_freer", Command_Freerun, "Death on Deathrun: a round without traps.");
	RegConsoleCmd("sm_freerun", Command_Freerun, "Death on Deathrun: a round without traps.");
}

public void OnMapStart()
{
	g_bRoundStarted = false;
	g_bFreerun = false;
	CreateTimer(1.0, Timer_Hud, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public void Event_RoundStart(Event event, const char[] name, bool dontBroadcast)
{
	g_bRoundStarted = true;
	g_bFreerun = false;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsDeath(client))
		{
			SetHudTextParamsEx(-1.0, -1.0, 1.0, {255, 255, 255, 255}, {0, 0, 0, 0}, 2, 0.1, 0.1, 0.1);
			ShowHudText(client, -1, "Freerun? Type !fr to grant runners a free round.");
			break;
		}
	}
}

public void Event_RoundOver(Event event, const char[] name, bool dontBroadcast)
{
	g_bRoundStarted = false;
	g_bFreerun = false;
}

public Action Command_Freerun(int client, int args)
{
	if (client < 1 || !IsClientInGame(client))
	{
		ReplyToCommand(client, "%sOnly a player can do a free run.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	if (GetClientTeam(client) != view_as<int>(TFTeam_Blue))
	{
		ReplyToCommand(client, "%sYou have to be Death to do a free run.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	if (!IsPlayerAlive(client))
	{
		ReplyToCommand(client, "%sYou have to be alive to do this.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	if (!g_bRoundStarted)
	{
		ReplyToCommand(client, "%sPlease wait for the round to start first.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	if (g_bFreerun)
	{
		ReplyToCommand(client, "%sThis round is a free run already.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	g_bFreerun = true;
	Call_StartForward(g_hOnStart);
	Call_Finish();
	TF2_RemoveAllWeapons(client);
	PrintHintTextToAll("FREERUN! Traps can no longer be activated.");
	SetHudTextParamsEx(-1.0, -1.0, 2.0, {255, 255, 255, 255}, {0, 0, 0, 0}, 2, 0.1, 0.1, 0.1);
	ShowHudText(client, -1, "FREERUN! Traps can no longer be activated.");
	return Plugin_Handled;
}

/** The traps go off by a button that Death uses or hits. */
public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon)
{
	if (!g_bFreerun || !(buttons & (IN_USE | IN_ATTACK)) || !IsDeath(client))
	{
		return Plugin_Continue;
	}
	buttons &= ~(IN_USE | IN_ATTACK);
	return Plugin_Changed;
}

public Action Timer_Hud(Handle timer)
{
	if (g_bFreerun)
	{
		for (int client = 1; client <= MaxClients; client++)
		{
			if (IsClientInGame(client) && !IsFakeClient(client))
			{
				SetHudTextParamsEx(-1.0, 0.88, 1.0, {255, 255, 255, 255}, {255, 255, 255, 200}, 2, 0.1, 0.1, 0.1);
				ShowHudText(client, -1, "Free Run");
			}
		}
	}
	return Plugin_Continue;
}

bool IsDeath(int client)
{
	return IsClientInGame(client) && IsPlayerAlive(client) && GetClientTeam(client) == view_as<int>(TFTeam_Blue);
}
