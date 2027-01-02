// Vote Extend: !extend, !ve, !voteextend or "extend" in chat, a share of the players gives the map more time.
// myst's Titan 2 plugin (2.0) from the old Hub, with its chat lines through titan-chattag (#1729): the tag, the
// colours and the voter's name loadout. Same commands, cvars and phrases (extendmap.phrases.txt).
// AFK players and their votes do not count, like in every other vote (#1408).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <titan/common/tag>
#undef REQUIRE_PLUGIN
#define TITAN_AFK_WATCH
#include <titan/afk>
#define REQUIRE_PLUGIN

ConVar g_cvMinutes;
ConVar g_cvMaxExtends;
ConVar g_cvMinPlayers;
ConVar g_cvShare;
ConVar g_cvRound;
GlobalForward g_hExtended; // UMC_OnMapExtended
int g_iExtends;
bool g_bVoted[MAXPLAYERS + 1];

public Plugin myinfo =
{
	name = "Titan 2 - Vote Extend",
	author = "myst",
	description = "Players vote for more time on the map",
	version = "2.4",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	LoadTranslations("extendmap.phrases");
	// The event of umc-core.sp for its own extensions. Without it the map votes hold on to a next map that was
	// already voted, and the next rtv changes to it at once (#6377).
	g_hExtended = new GlobalForward("UMC_OnMapExtended", ET_Ignore);
	g_cvMinutes = CreateConVar("sm_extendmap_extendtime", "20", "Minutes a passed vote adds to the map", _, true, 1.0);
	g_cvMinPlayers = CreateConVar("sm_extendmap_minplayers", "1", "Players on the server needed for the vote", _, true, 1.0);
	g_cvMaxExtends = CreateConVar("sm_extendmap_maxextends", "10", "How many times one map can be extended", _, true, 0.0);
	g_cvShare = CreateConVar("sm_extendmap_percentagereq", "0.60", "Share of the players needed to extend the map", _, true, 0.05, true, 1.0);
	g_cvRound = CreateConVar("sm_extendmap_extendcurrentround", "0", "Also extend the current round (servers where the time limit is the round time)", _, true, 0.0, true, 1.0);
	RegConsoleCmd("sm_ve", Command_VoteExtend, "Vote to extend the map");
	RegConsoleCmd("sm_extend", Command_VoteExtend, "Vote to extend the map");
	RegConsoleCmd("sm_voteextend", Command_VoteExtend, "Vote to extend the map");
}

public void OnMapStart()
{
	g_iExtends = 0;
	ResetVotes();
}

public void OnClientDisconnect(int client)
{
	g_bVoted[client] = false;
	RequestFrame(Frame_Recount); // at a map change everybody has left by then
}

public void Frame_Recount()
{
	Recount();
}

/** <titan/afk>: somebody went AFK or came back. */
public void TitanAfk_OnChanged(int client, bool afk)
{
	Recount();
}

public void OnClientSayCommand_Post(int client, const char[] command, const char[] sArgs)
{
	if (StrEqual(sArgs, "extend", false))
	{
		Vote(client);
	}
}

public Action Command_VoteExtend(int client, int args)
{
	if (client < 1)
	{
		ReplyToCommand(client, "%sThis command is for players in the game.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	Vote(client);
	return Plugin_Handled;
}

void Vote(int client)
{
	if (client < 1 || !IsClientInGame(client))
	{
		return;
	}
	TitanAfk_Touch(client);
	if (!CanExtend())
	{
		PrintToChat(client, "%sThis map has no time limit, so there is nothing to extend.", TITAN_TAG);
		return;
	}
	int afk;
	int active = TitanAfk_Count(afk);
	if (active + afk < g_cvMinPlayers.IntValue) // a limit of the server, not of the vote
	{
		PrintToChat(client, "%s%t", TITAN_TAG, "Min Players To Extend");
		return;
	}
	if (g_iExtends >= g_cvMaxExtends.IntValue)
	{
		PrintToChat(client, "%s%t", TITAN_TAG, "Max Extends Reached");
		return;
	}
	int needed = TitanAfk_Needed(active, g_cvShare.FloatValue);
	if (g_bVoted[client])
	{
		PrintToChat(client, "%s%t", TITAN_TAG, "Already Voted for Extend", CountVotes(), needed);
		return;
	}
	g_bVoted[client] = true;
	char name[MAX_NAME_LENGTH];
	GetClientName(client, name, sizeof(name));
	PrintToChatAll("%s%t", TITAN_TAG_NAMES, "Vote for Extend Accepted", name, CountVotes(), needed);
	Recount();
}

/** MvM maps have no time limit: a passed vote would change nothing there. */
bool CanExtend()
{
	return FindConVar("mp_timelimit").IntValue > 0 || g_cvRound.BoolValue;
}

/** Gives the map more time once enough of the active players want it. */
void Recount()
{
	int afk;
	int active = TitanAfk_Count(afk);
	if (CanExtend() && active + afk >= g_cvMinPlayers.IntValue && TitanAfk_Met(CountVotes(), TitanAfk_Needed(active, g_cvShare.FloatValue)))
	{
		ExtendCurrentMap();
	}
}

void ExtendCurrentMap()
{
	int minutes = g_cvMinutes.IntValue;
	PrintToChatAll("%s%t", TITAN_PLAIN, "Current Map Extended", minutes);
	if (FindConVar("mp_timelimit").IntValue > 0)
	{
		ExtendMapTimeLimit(minutes * 60);
	}
	if (g_cvRound.BoolValue)
	{
		GameRules_SetProp("m_iRoundTime", GameRules_GetProp("m_iRoundTime") + minutes * 60, 4, 0, true);
	}
	g_iExtends++;
	ResetVotes();
	Call_StartForward(g_hExtended); // last: the vote at the end of the map reads the new time
	Call_Finish();
}

void ResetVotes()
{
	for (int i = 1; i <= MaxClients; i++)
	{
		g_bVoted[i] = false;
	}
}

/** Votes of the players who are not AFK. */
int CountVotes()
{
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (g_bVoted[i] && IsClientInGame(i) && !TitanAfk_Is(i))
		{
			count++;
		}
	}
	return count;
}
