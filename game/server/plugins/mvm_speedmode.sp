// mvm_speedmode: /ready (also !votespeed, !voteskip, !voteready), the defenders' vote to ready
// everyone up at once (#1439). The menu has two choices:
//   - this wave: everyone is readied up now, and again after every lost try, until the wave is won;
//   - every wave of this map: the same through wins and losses, until the map ends or it is voted off.
// `/ready wave`, `/ready map` and `/ready off` skip the menu. While it is on nobody can unready, and
// a player who joins or changes team in the setup is readied up too. TF2 clears the ready states
// when a wave is lost and takes no ready before the new setup runs, so a timer readies everyone once
// it does. Nothing is readied while every defender is AFK, so no empty wave starts (#1154).
// The rules are in include/titan/readyvote.inc (tests/test-titan-readyvote.sp), the command, menu and
// vote in mvm_speedmode/vote.sp.
//
// Took over the commands of the old titan MvM servers' speed vote (myst, 1.0), which readied nobody
// when it passed and skipped lost waves. Built by setup.sh with TITAN_GAMEMODES=mvm; needs
// nativevotes (include/nativevotes.inc).
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <titan/version>
#include <sdktools>
#include <nativevotes>
#include <titan/common/aot-side>
#include <titan/common/tag>
#include <titan/menu>
#include <titan/readyvote>
#undef REQUIRE_PLUGIN
#include <titan/afk>
#define REQUIRE_PLUGIN

/** Seconds before a player TF2 did not ready up is tried again. */
#define RETRY_WAIT 5.0

ReadyMode g_Mode = ReadyMode_Off;
ReadyMode g_Want = ReadyMode_Off;     // what the running vote asks for
int g_iTarget;                        // the wave of a one-wave vote
char g_sMission[PLATFORM_MAX_PATH];   // the mission of that wave
static bool g_bBegan;                        // mvm_begin_wave fired
int g_iWave;                          // the wave that runs, 0 in setup
static int g_iLost;                          // the lost wave this setup is a retry of, or 0
static float g_fSetupAt;                     // game time the setup was first seen, 0.0 outside it
bool g_bAnnounced;                    // this setup's chat line was shown
static float g_fNextTry;
static bool g_bRefused[MAXPLAYERS + 1];      // logged this setup: TF2 did not ready them up

public Plugin myinfo =
{
	name        = "Vote for Speed Mode",
	author      = "myst, Titan",
	description = "/ready: a vote to ready everyone up for one MvM wave or for the whole map",
	version     = TITAN_VERSION,
	url         = "https://titan.tf"
};

public void OnPluginStart()
{
	AddCommandListener(Command_ReadyState, "tournament_player_readystate");
	RegConsoleCmd("sm_ready", Command_Ready, "MvM: vote to ready everyone up, with /ready, /ready wave, /ready map or /ready off");
	RegConsoleCmd("sm_votespeed", Command_Ready, "MvM: vote to ready everyone up, with /ready, /ready wave, /ready map or /ready off");
	RegConsoleCmd("sm_voteskip", Command_Ready, "MvM: vote to ready everyone up, with /ready, /ready wave, /ready map or /ready off");
	RegConsoleCmd("sm_voteready", Command_Ready, "MvM: vote to ready everyone up, with /ready, /ready wave, /ready map or /ready off");
	HookEvent("mvm_begin_wave", Event_WaveBegin, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_complete", Event_WaveWon, EventHookMode_PostNoCopy);
	CreateTimer(1.0, Timer_Ready, _, TIMER_REPEAT);
}

public APLRes AskPluginLoad2(Handle self, bool late, char[] error, int maxlen)
{
	Titan_MarkAotOptional();
	return APLRes_Success;
}

public void OnMapStart()
{
	g_Mode = ReadyMode_Off;
	g_Want = ReadyMode_Off;
	g_bBegan = false;
	g_iWave = 0;
	g_iLost = 0;
	g_fSetupAt = 0.0;
}

public void OnClientDisconnect(int client)
{
	g_bRefused[client] = false;
	if (g_Mode == ReadyMode_Off)
	{
		return;
	}
	for (int other = 1; other <= MaxClients; other++)
	{
		if (other != client && IsClientConnected(other) && !IsFakeClient(other))
		{
			return;
		}
	}
	// Here, not in the timer: an empty server sleeps. The next group votes for itself (titantf/titan#3165).
	g_Mode = ReadyMode_Off;
	LogMessage("Auto ready is off: everyone left.");
}

// ---------------------------------------------------------------- the game

bool Game_IsMvM()
{
	return GameRules_GetProp("m_bPlayingMannVsMachine") != 0;
}

/** The only state in which TF2 takes a ready. */
bool Game_InSetup()
{
	return Game_IsMvM() && GameRules_GetRoundState() == RoundState_BetweenRounds;
}

int Game_Wave()
{
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	return resource == -1 ? 0 : GetEntProp(resource, Prop_Send, "m_nMannVsMachineWaveCount");
}

void Game_Mission(char[] out, int maxlen)
{
	out[0] = '\0';
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	if (resource != -1)
	{
		GetEntPropString(resource, Prop_Send, "m_iszMvMPopfileName", out, maxlen);
	}
}

static bool Game_SameMission()
{
	char mission[PLATFORM_MAX_PATH];
	Game_Mission(mission, sizeof(mission));
	return StrEqual(mission, g_sMission);
}

/** On the side the players fight on: RED, or BLU when Attack on Teufort has them there. Bots too. */
static bool Player_OnSide(int client)
{
	return IsClientInGame(client) && !IsClientSourceTV(client) && !IsClientReplay(client)
		&& GetClientTeam(client) == Titan_HumanTeam();
}

bool Player_IsDefender(int client)
{
	return Player_OnSide(client) && !IsFakeClient(client);
}

static bool Player_IsReady(int client)
{
	return GameRules_GetProp("m_bPlayerReady", 1, client) != 0;
}

/** Defenders who are not AFK. */
int Defenders_Active()
{
	int active;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Player_IsDefender(client) && !TitanAfk_Is(client))
		{
			active++;
		}
	}
	return active;
}

bool Defenders_AllReady()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Player_IsDefender(client) && !Player_IsReady(client))
		{
			return false;
		}
	}
	return true;
}

/**
 * Readies up everyone on that side who is not ready, bots too: TF2 waits for all of them. Returns how
 * many it readied; `refused` gets how many TF2 did not take, each logged once a setup.
 */
int Defenders_Ready(int &refused)
{
	int count;
	refused = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Player_OnSide(client) || Player_IsReady(client))
		{
			continue;
		}
		// "auto" is for titan-mvm/ready.sp: the player did not do this. TF2 reads only the 1.
		FakeClientCommand(client, "tournament_player_readystate 1 auto");
		if (Player_IsReady(client))
		{
			count++;
			continue;
		}
		refused++;
		if (!g_bRefused[client])
		{
			g_bRefused[client] = true;
			LogMessage("TF2 did not take the ready of %N (class %d).", client, GetEntProp(client, Prop_Send, "m_iClass"));
		}
	}
	return count;
}

// ---------------------------------------------------------------- auto ready

public void Event_WaveBegin(Event event, const char[] name, bool dontBroadcast)
{
	g_bBegan = true;
}

public void Event_WaveWon(Event event, const char[] name, bool dontBroadcast)
{
	int won = g_iWave > 0 ? g_iWave : g_iTarget;
	g_bBegan = false;
	g_iWave = 0;
	g_iLost = 0;
	ReadyMode mode = ReadyVote_AfterWin(g_Mode, won, g_iTarget);
	if (mode != g_Mode)
	{
		g_Mode = mode;
		LogMessage("Wave %d was won: auto ready for it is off.", won);
		PrintToChatAll(TITAN_PLAIN ... "Wave %d is won, so auto ready is off again. Type /ready for the next one.", won);
	}
}

public Action Timer_Ready(Handle timer)
{
	if (!Game_InSetup())
	{
		g_fSetupAt = 0.0;
		if (g_bBegan && Game_IsMvM() && GameRules_GetRoundState() == RoundState_RoundRunning)
		{
			g_iWave = Game_Wave();
			g_iLost = 0;
			Game_Mission(g_sMission, sizeof(g_sMission));
		}
		return Plugin_Continue;
	}
	float now = GetGameTime();
	if (g_fSetupAt <= 0.0)
	{
		Setup_Begin(now);
	}
	Setup_Ready(now);
	return Plugin_Continue;
}

/** A new setup. A wave that ran, was not won and comes again was lost; another wave is a voted jump. */
static void Setup_Begin(float now)
{
	g_fSetupAt = now;
	g_fNextTry = 0.0;
	g_bAnnounced = false;
	for (int client = 1; client <= MaxClients; client++)
	{
		g_bRefused[client] = false;
	}
	if (g_iWave > 0)
	{
		g_iLost = Game_SameMission() && Game_Wave() == g_iWave ? g_iWave : 0;
		g_iWave = 0;
	}
	g_bBegan = false;
}

static void Setup_Ready(float now)
{
	float setupFor = now - g_fSetupAt;
	if (g_Mode == ReadyMode_Off || now < g_fNextTry
		|| !ReadyVote_Due(g_Mode, setupFor, g_iLost > 0, Defenders_Active()))
	{
		return;
	}
	int wave = Game_Wave();
	if (ReadyVote_InSetup(g_Mode, Game_SameMission(), wave, g_iTarget) == ReadyMode_Off)
	{
		g_Mode = ReadyMode_Off;
		LogMessage("Auto ready for wave %d is off: the mission or the wave changed.", g_iTarget);
		PrintToChatAll(TITAN_PLAIN ... "Auto ready is off again: the mission or the wave changed.");
		return;
	}
	if (ReadyVote_CountingDown(GameRules_GetPropFloat("m_flRestartRoundTime") - now))
	{
		return;
	}
	int refused;
	int count = Defenders_Ready(refused);
	if (refused > 0)
	{
		g_fNextTry = now + RETRY_WAIT;
	}
	if (count == 0)
	{
		return;
	}
	if (g_bAnnounced)
	{
		LogMessage("Auto ready readied %d more %s (wave %d).", count, count == 1 ? "defender" : "defenders", wave);
		return;
	}
	g_bAnnounced = true;
	if (g_iLost > 0)
	{
		LogMessage("Wave %d was lost: auto ready readied %d %s for the retry.", g_iLost, count, count == 1 ? "defender" : "defenders");
		PrintToChatAll(TITAN_PLAIN ... "Wave %d was lost. Everyone is ready again, the retry is starting.", g_iLost);
		return;
	}
	LogMessage("Auto ready readied %d %s for wave %d.", count, count == 1 ? "defender" : "defenders", wave);
	PrintToChatAll(TITAN_PLAIN ... "Auto ready: everyone is ready, wave %d is starting.", wave);
}

/** Nobody can unready while auto ready is on. */
public Action Command_ReadyState(int client, const char[] command, int argc)
{
	if (g_Mode == ReadyMode_Off || client < 1 || argc < 1 || GetCmdArgInt(1) != 0 || !Game_InSetup())
	{
		return Plugin_Continue;
	}
	if (IsClientInGame(client) && !IsFakeClient(client))
	{
		PrintCenterText(client, "Auto ready is on. Type /ready to vote it off.");
	}
	return Plugin_Handled;
}

#include "mvm_speedmode/vote.sp"
