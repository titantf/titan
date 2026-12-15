// mvm_speedmode: /ready (also !votespeed, !voteskip, !voteready), a NativeVotes yes/no vote that
// turns automatic readying on or off: with it on, every player is readied one second after each
// wave, so the next wave starts at once, and nobody can unready. Off again on every map.
// The old titan MvM servers' plugin (myst, 1.0; Plugins/mvm_speedmode.sp), kept as it was: only
// ported to the SourceMod 1.12 compiler, and the ready loop now reaches the last client slot too
// (titantf/titan#603). Built by setup.sh with TITAN_GAMEMODES=mvm; needs nativevotes
// (include/nativevotes.inc).
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>
#include <nativevotes>

bool g_bSpeed = false;

public Plugin myinfo =
{
	name        = "Vote for Speed Mode",
	author      = "myst",
	description = "Adds a command that allows players to vote to speed through the mission.",
	version     = "1.0",
	url         = "http://www.sourcemod.net"
};

public void OnPluginStart()
{
	RegConsoleCmd("tournament_player_readystate", Command_Block);
	RegConsoleCmd("sm_votespeed", Command_VoteSpeed, "Vote to turn automatic readying in MvM on or off");
	RegConsoleCmd("sm_voteskip", Command_VoteSpeed, "Vote to turn automatic readying in MvM on or off");
	RegConsoleCmd("sm_ready", Command_VoteSpeed, "Vote to turn automatic readying in MvM on or off");
	RegConsoleCmd("sm_voteready", Command_VoteSpeed, "Vote to turn automatic readying in MvM on or off");

	HookEvent("mvm_wave_complete", Event_WaveComplete);
}

// Reset speed mode on map change
public void OnMapStart()
{
	g_bSpeed = false;
}

// Block the unready command while speed mode is on
public Action Command_Block(int iClient, int iArgs)
{
	char sArg[20];
	GetCmdArg(1, sArg, sizeof(sArg));

	if (StringToInt(sArg) == 0 && g_bSpeed)
	{
		return Plugin_Handled;
	}

	return Plugin_Continue;
}

public Action Command_VoteSpeed(int iClient, int iArgs)
{
	// Check cooldown
	if (!NativeVotes_IsNewVoteAllowed())
	{
		int seconds = NativeVotes_CheckVoteDelay();
		PrintCenterText(iClient, "Vote is not allowed for %d more seconds.", seconds);
		return Plugin_Handled;
	}

	// Check if a vote is in progress
	if (NativeVotes_IsVoteInProgress())
	{
		PrintCenterText(iClient, "A vote is already in progress.");
		return Plugin_Handled;
	}

	// Check if it is the last wave
	if (MvM_GetCurrentWave() == MvM_GetTotalWaves())
	{
		PrintCenterText(iClient, "This is already the last wave.");
		return Plugin_Handled;
	}

	Handle hVote = NativeVotes_Create(NativeVotes_SpeedMode, NativeVotesType_Custom_YesNo);

	char sFormat[64];
	Format(sFormat, sizeof(sFormat), "%s Automatic Readying?", (g_bSpeed) ? "Disable" : "Enable");

	NativeVotes_SetInitiator(hVote, iClient);
	NativeVotes_SetDetails(hVote, sFormat);
	PrintCenterTextAll("%N called a vote to %s automatically ready all players.", iClient, (g_bSpeed) ? "disable" : "enable");

	NativeVotes_DisplayToAll(hVote, 20);
	return Plugin_Handled;
}

public int NativeVotes_SpeedMode(Handle hVote, MenuAction action, int param1, int param2)
{
	switch (action)
	{
		case MenuAction_End:
		{
			delete hVote;
		}
		case MenuAction_VoteCancel:
		{
			if (param1 == VoteCancel_NoVotes)
			{
				NativeVotes_DisplayFail(hVote, NativeVotesFail_NotEnoughVotes);
			}
			else
			{
				NativeVotes_DisplayFail(hVote, NativeVotesFail_Generic);
			}
		}
		case MenuAction_VoteEnd:
		{
			if (param1 == NATIVEVOTES_VOTE_YES)
			{
				char sFormat[64];
				Format(sFormat, sizeof(sFormat), "%s Automatic Readying..", (g_bSpeed) ? "Disabling" : "Enabling");

				NativeVotes_DisplayPass(hVote, sFormat);
				g_bSpeed = !g_bSpeed;
			}
			else if (param1 == NATIVEVOTES_VOTE_NO)
			{
				NativeVotes_DisplayFail(hVote, NativeVotesFail_Loses);
			}
			else
			{
				NativeVotes_DisplayFail(hVote, NativeVotesFail_NotEnoughVotes);
			}
		}
	}
	return 0;
}

public void Event_WaveComplete(Event hEvent, const char[] sEventName, bool bDontBroadcast)
{
	if (MvM_GetCurrentWave() != MvM_GetTotalWaves() && g_bSpeed)
	{
		PrintCenterTextAll("Speed mode active. The next wave will begin immediately.");
		PrintToChatAll("\x07FFFFFFSpeed mode active. The next wave will begin immediately.");
		CreateTimer(1.0, MvM_ReadyAll); // does not work unless it is on a timer
	}
}

int MvM_GetCurrentWave()
{
	int iEnt = FindEntityByClassname(-1, "tf_objective_resource");
	return GetEntProp(iEnt, Prop_Send, "m_nMannVsMachineWaveCount");
}

int MvM_GetTotalWaves()
{
	int iEnt = FindEntityByClassname(-1, "tf_objective_resource");
	return GetEntProp(iEnt, Prop_Send, "m_nMannVsMachineMaxWaveCount");
}

// Ready up all players
public Action MvM_ReadyAll(Handle hTimer)
{
	for (int iClient = 1; iClient <= MaxClients; iClient++)
	{
		if (IsValidClient(iClient))
		{
			FakeClientCommand(iClient, "tournament_player_readystate 1");
		}
	}
	return Plugin_Stop;
}

bool IsValidClient(int iClient, bool bReplay = true)
{
	if (iClient <= 0 || iClient > MaxClients || !IsClientInGame(iClient))
		return false;
	if (bReplay && (IsClientSourceTV(iClient) || IsClientReplay(iClient)))
		return false;
	return true;
}
