// mvm_restart_wave: /voterestart, a NativeVotes yes/no vote to restart the running MvM wave.
// The old titan MvM servers' plugin (Benoist3012, 1.0.0; Plugins/mvm_restart_wave.sp), kept as it
// was: only ported to the SourceMod 1.12 compiler (titantf/titan#603). Built by setup.sh with
// TITAN_GAMEMODES=mvm; needs nativevotes (include/nativevotes.inc).
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>
#include <nativevotes>
#include <titan/readyvote>
#include <titan/common/aot-side>

/** Seconds a map's boss_deploy_relay gets to end the round. The slowest one takes 1. */
#define RELAY_WAIT 3.0

// Attack on Teufort's wave restart (AOT 1.4.1, aot.inc), for normal maps (titantf/titan#612).
native bool AOT_RestartWave();

int g_iWavesBegun;   // counts mvm_begin_wave
int g_iVoteBegun;    // the same when the vote started

public Plugin myinfo =
{
	name        = "Vote To Restart Wave",
	author      = "Benoist3012",
	description = "Adds a command that allows players to vote to restart the current wave.",
	version     = "1.1.4",
	url         = "http://www.sourcemod.net"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	Titan_MarkAotOptional();
	MarkNativeAsOptional("AOT_RestartWave");
	return APLRes_Success;
}

public void OnPluginStart()
{
	RegConsoleCmd("sm_voterestart", Command_VoteWaveRestart, "Vote to restart the current MvM wave");
	HookEvent("mvm_begin_wave", Event_WaveBegin, EventHookMode_PostNoCopy);
}

public void Event_WaveBegin(Event event, const char[] name, bool dontBroadcast)
{
	g_iWavesBegun++;
}

public Action Command_VoteWaveRestart(int iClient, int iArgs)
{
	if (iClient == 0)
	{
		ReplyToCommand(iClient, "This command is for players in the game.");
		return Plugin_Handled;
	}

	// On a normal map a yes would only end the round.
	if (GameRules_GetProp("m_bPlayingMannVsMachine") == 0 && !(LibraryExists("aot") && AOT_IsActive()))
	{
		PrintCenterText(iClient, "There are no waves on this map.");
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

	// Cannot vote to restart wave if the wave isn't even running!
	if (GameRules_GetRoundState() != RoundState_RoundRunning)
	{
		PrintCenterText(iClient, "This vote can only be called during a wave.");
		return Plugin_Handled;
	}

	g_iVoteBegun = g_iWavesBegun;
	Handle hVote = NativeVotes_Create(NativeVotes_RestartWave, NativeVotesType_Custom_YesNo);

	NativeVotes_SetInitiator(hVote, iClient);
	NativeVotes_SetDetails(hVote, "Should the wave be restarted?"); // not "Restart game?", which is the mission restart
	PrintCenterTextAll("%N called a vote to restart the current wave.", iClient);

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
			// NativeVotes picks the winner of a tie at random: a tie is a no here, as in the other votes.
			int votes, total;
			GetMenuVoteInfo(param2, votes, total);
			if (param1 == NATIVEVOTES_VOTE_YES && ReadyVote_Passed(votes, total))
			{
				// The wave can be over and the next one running when the vote ends: that one was not voted on.
				if (g_iWavesBegun != g_iVoteBegun)
				{
					NativeVotes_DisplayFail(hVote, NativeVotesFail_Generic);
					PrintCenterTextAll("The wave has already ended.");
					return 0;
				}
				NativeVotes_DisplayPass(hVote, "Restarting Wave..");
				ForceWaveRestart();
			}
			else
			{
				NativeVotes_DisplayFail(hVote, NativeVotesFail_Loses);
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

	// A normal map has no robot hatch to blow up: AOT fails the wave itself.
	if (LibraryExists("aot") && AOT_IsActive())
	{
		AOT_RestartWave();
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
			// On some maps the relay does not end the round (mvm_despacito, mvm_stronghold; titantf/titan#3164).
			CreateTimer(RELAY_WAIT, Timer_StillRunning, _, TIMER_FLAG_NO_MAPCHANGE);
			return;
		}
	}

	EndRound();
}

public Action Timer_StillRunning(Handle timer)
{
	if (GameRules_GetRoundState() == RoundState_RoundRunning)
	{
		LogMessage("boss_deploy_relay did not end the wave: ending it now.");
		EndRound();
	}
	return Plugin_Stop;
}

/** A BLU victory without the map's help. */
static void EndRound()
{
	int iEnt = FindEntityByClassname(-1, "game_round_win");
	if (iEnt == -1)
	{
		iEnt = CreateEntityByName("game_round_win");
	}

	// Set the team to be BLU, then force a BLU victory.
	SetVariantInt(3);
	AcceptEntityInput(iEnt, "SetTeam");
	AcceptEntityInput(iEnt, "RoundWin");
}
