// mvm_restart_wave: /voterestart, a NativeVotes yes/no vote to restart the running MvM wave.
// The old titan MvM servers' plugin (Benoist3012, 1.0.0; Plugins/mvm_restart_wave.sp), kept as it
// was: only ported to the SourceMod 1.12 compiler (titantf/titan#603). Built by setup.sh with
// TITAN_GAMEMODES=mvm; needs nativevotes (include/nativevotes.inc).
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>
#include <nativevotes>

public Plugin myinfo =
{
	name        = "Vote To Restart Wave",
	author      = "Benoist3012",
	description = "Adds a command that allows players to vote to restart the current wave.",
	version     = "1.0.0",
	url         = "http://www.sourcemod.net"
};

public void OnPluginStart()
{
	RegConsoleCmd("sm_voterestart", Command_VoteWaveRestart, "Vote to restart the current MvM wave");
}

public Action Command_VoteWaveRestart(int iClient, int iArgs)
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

	// Cannot vote to restart wave if the wave isn't even running!
	if (GameRules_GetRoundState() != RoundState_RoundRunning)
	{
		PrintCenterText(iClient, "This vote can only be called during a wave.");
		return Plugin_Handled;
	}

	Handle hVote = NativeVotes_Create(NativeVotes_RestartWave, NativeVotesType_Custom_YesNo);

	NativeVotes_SetInitiator(hVote, iClient);
	NativeVotes_SetDetails(hVote, "Should the wave be restarted?"); // not "Restart game?", which is the mission restart
	PrintCenterTextAll("%N called a vote to restart the current wave.", iClient);

	NativeVotes_DisplayToAll(hVote, 20);
	return Plugin_Handled;
}

public int NativeVotes_RestartWave(Handle hVote, MenuAction action, int param1, int param2)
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
				NativeVotes_DisplayPass(hVote, "Restarting Wave..");
				ForceWaveRestart();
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

// Forces the BLU team to win and makes the wave restart.
void ForceWaveRestart()
{
	// Check roundstate before firing or else we'll break MvM horribly.
	if (GameRules_GetRoundState() != RoundState_RoundRunning)
	{
		PrintCenterTextAll("The wave has already ended.");
		return;
	}

	// Typically firing boss_deploy_relay will do the job.
	int iEnt = -1;
	char RelayName[64];
	while ((iEnt = FindEntityByClassname(iEnt, "logic_relay")) != -1)
	{
		GetEntPropString(iEnt, Prop_Data, "m_iName", RelayName, sizeof(RelayName));
		if (StrEqual(RelayName, "boss_deploy_relay"))
		{
			AcceptEntityInput(iEnt, "Trigger"); // ent_fire boss_deploy_relay Trigger
			return;
		}
	}

	// If that didn't work, find the game_round_win entity:
	iEnt = FindEntityByClassname(-1, "game_round_win");
	if (iEnt == -1)
	{
		iEnt = CreateEntityByName("game_round_win");
	}

	// Set the team to be BLU, then force a BLU victory.
	SetVariantInt(3);
	AcceptEntityInput(iEnt, "SetTeam");
	AcceptEntityInput(iEnt, "RoundWin");
}
