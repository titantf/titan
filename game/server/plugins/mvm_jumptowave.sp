// mvm_jumptowave: /wave <n>, a NativeVotes yes/no vote to skip to wave n of the MvM mission.
// The old titan MvM servers' plugin (myst, 1.0; Plugins/mvm_jumptowave.sp), kept as it was: only
// ported to the SourceMod 1.12 compiler (titantf/titan#603). Built by setup.sh with
// TITAN_GAMEMODES=mvm; needs nativevotes (include/nativevotes.inc).
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>
#include <nativevotes>

int g_iJumpWave = 1;
int g_iOldFlags = -1;

public Plugin myinfo =
{
	name        = "Vote To Jump Wave",
	author      = "myst",
	description = "Adds a command that allows players to vote to jump to a wave.",
	version     = "1.0",
	url         = "http://www.sourcemod.net"
};

public void OnPluginStart()
{
	RegConsoleCmd("sm_wave", Command_VoteWave, "Vote to skip to an MvM wave: sm_wave <wave number>");
}

public Action Command_VoteWave(int iClient, int iArgs)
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

	if (iArgs != 1)
	{
		PrintCenterText(iClient, "Usage: sm_wave <wave number>");
		return Plugin_Handled;
	}

	char sArg[20];
	GetCmdArg(1, sArg, sizeof(sArg));

	g_iJumpWave = StringToInt(sArg);

	// Check if wave number exists
	if (g_iJumpWave > MvM_GetTotalWaves() || g_iJumpWave < 1)
	{
		PrintCenterText(iClient, "The wave indicated does not exist in this mission.");
		return Plugin_Handled;
	}

	// Check if it is the same wave
	if (g_iJumpWave == MvM_GetCurrentWave())
	{
		PrintCenterText(iClient, "The wave indicated is the current wave.");
		return Plugin_Handled;
	}

	Handle hVote = NativeVotes_Create(NativeVotes_JumpWave, NativeVotesType_Custom_YesNo);

	char sFormat[64];
	Format(sFormat, sizeof(sFormat), "Skip to Wave %i?", StringToInt(sArg));

	NativeVotes_SetInitiator(hVote, iClient);
	NativeVotes_SetDetails(hVote, sFormat);
	PrintCenterTextAll("%N called a vote to skip to Wave %i.", iClient, StringToInt(sArg));

	NativeVotes_DisplayToAll(hVote, 20);
	return Plugin_Handled;
}

public int NativeVotes_JumpWave(Handle hVote, MenuAction action, int param1, int param2)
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
				Format(sFormat, sizeof(sFormat), "Skipping to Wave %i..", g_iJumpWave);

				NativeVotes_DisplayPass(hVote, sFormat);
				MvM_JumpToWave(g_iJumpWave);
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

// tf_mvm_jump_to_wave is a cheat command: run it from the server with the flag lifted for a moment
// (sv_cheats itself is never touched).
void MvM_JumpToWave(int iWave)
{
	g_iOldFlags = GetCommandFlags("tf_mvm_jump_to_wave");
	SetCommandFlags("tf_mvm_jump_to_wave", g_iOldFlags & ~FCVAR_CHEAT);

	ServerCommand("tf_mvm_jump_to_wave %d", iWave);
	CreateTimer(0.25, Timer_ResetFlag);
}

public Action Timer_ResetFlag(Handle hTimer)
{
	SetCommandFlags("tf_mvm_jump_to_wave", g_iOldFlags);
	return Plugin_Stop;
}
