// mvm_jumptowave: /wave <n>, a NativeVotes yes/no vote to skip to wave n of the MvM mission.
// The old titan MvM servers' plugin (myst, 1.0; Plugins/mvm_jumptowave.sp), kept as it was: only
// ported to the SourceMod 1.12 compiler (titantf/titan#603). Built by setup.sh with
// TITAN_GAMEMODES=mvm; needs nativevotes (include/nativevotes.inc).
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <titan/version>
#include <sdktools>
#include <nativevotes>
#include <titan/readyvote>
#include <titan/common/aot-side>

int g_iJumpWave = 1;
char g_sJumpMission[PLATFORM_MAX_PATH]; // the mission the vote is for
int g_iOldFlags = -1;

public Plugin myinfo =
{
	name        = "Vote To Jump Wave",
	author      = "myst",
	description = "Adds a command that allows players to vote to jump to a wave.",
	version     = TITAN_VERSION,
	url         = "http://www.sourcemod.net"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	Titan_MarkAotOptional();
	return APLRes_Success;
}

public void OnPluginStart()
{
	RegConsoleCmd("sm_wave", Command_VoteWave, "Vote to skip to an MvM wave: sm_wave <wave number>");
}

public Action Command_VoteWave(int iClient, int iArgs)
{
	if (iClient == 0)
	{
		ReplyToCommand(iClient, "This command is for players in the game.");
		return Plugin_Handled;
	}

	if (GetClientTeam(iClient) != Titan_HumanTeam()) // RED, or BLU on Attack on Teufort (#3560)
	{
		PrintCenterText(iClient, "Only players on %s can call this vote.", Titan_HumansOnBlu() ? "BLU" : "RED");
		return Plugin_Handled;
	}

	// Check if a vote is in progress (first: a running vote is no new vote allowed either)
	if (NativeVotes_IsVoteInProgress() || IsVoteInProgress())
	{
		PrintCenterText(iClient, "A vote is already in progress.");
		return Plugin_Handled;
	}

	// Check cooldown
	if (!NativeVotes_IsNewVoteAllowed())
	{
		int seconds = NativeVotes_CheckVoteDelay();
		PrintCenterText(iClient, "Next vote in %d s.", seconds);
		return Plugin_Handled;
	}

	char sArg[20];
	GetCmdArg(1, sArg, sizeof(sArg));

	// "3abc" is no wave number
	if (iArgs != 1 || StringToIntEx(sArg, g_iJumpWave) != strlen(sArg))
	{
		PrintCenterText(iClient, "Usage: /wave <number>");
		return Plugin_Handled;
	}

	// Check if wave number exists
	if (g_iJumpWave > MvM_GetTotalWaves() || g_iJumpWave < 1)
	{
		PrintCenterText(iClient, "This mission has no such wave.");
		return Plugin_Handled;
	}

	// Check if it is the same wave
	if (g_iJumpWave == MvM_GetCurrentWave())
	{
		PrintCenterText(iClient, "You are already on that wave.");
		return Plugin_Handled;
	}

	MvM_GetMission(g_sJumpMission, sizeof(g_sJumpMission));
	Handle hVote = NativeVotes_Create(NativeVotes_JumpWave, NativeVotesType_Custom_YesNo);

	char sFormat[64];
	Format(sFormat, sizeof(sFormat), "Jump to Wave %i?", StringToInt(sArg));

	NativeVotes_SetInitiator(hVote, iClient);
	NativeVotes_SetDetails(hVote, sFormat);
	PrintCenterTextAll("%N called a vote to jump to Wave %i.", iClient, StringToInt(sArg));

	int iVoters[MAXPLAYERS + 1];
	int iCount = GetDefenders(iVoters);
	NativeVotes_Display(hVote, iVoters, iCount, 20);
	return Plugin_Handled;
}

/** Everyone who fights the wave. Spectators don't vote on it. */
int GetDefenders(int[] iPlayers)
{
	int iTeam = Titan_HumanTeam();
	int iCount;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && !IsFakeClient(i) && GetClientTeam(i) == iTeam)
		{
			iPlayers[iCount++] = i;
		}
	}
	return iCount;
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
			// NativeVotes picks the winner of a tie at random: a tie is a no here, as in the other votes.
			int votes, total;
			GetMenuVoteInfo(param2, votes, total);
			if (param1 == NATIVEVOTES_VOTE_YES && ReadyVote_Passed(votes, total))
			{
				// The vote ran 20 seconds: another mission or that wave may have come meanwhile (#3588).
				char sMission[PLATFORM_MAX_PATH];
				MvM_GetMission(sMission, sizeof(sMission));
				if (!StrEqual(sMission, g_sJumpMission, false) || g_iJumpWave > MvM_GetTotalWaves() || g_iJumpWave == MvM_GetCurrentWave())
				{
					NativeVotes_DisplayFail(hVote, NativeVotesFail_Generic);
					PrintCenterTextAll("The mission or wave changed during the vote. Vote again.");
					return 0;
				}

				char sFormat[64];
				Format(sFormat, sizeof(sFormat), "Jumping to Wave %i..", g_iJumpWave);

				NativeVotes_DisplayPass(hVote, sFormat);
				MvM_JumpToWave(g_iJumpWave);
			}
			else
			{
				NativeVotes_DisplayFail(hVote, NativeVotesFail_Loses);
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

void MvM_GetMission(char[] sMission, int iLength)
{
	int iEnt = FindEntityByClassname(-1, "tf_objective_resource");
	GetEntPropString(iEnt, Prop_Send, "m_iszMvMPopfileName", sMission, iLength);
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
