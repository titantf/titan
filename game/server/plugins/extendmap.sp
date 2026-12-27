// Vote Extend: !extend, !ve, !voteextend or "extend" in chat, a share of the players gives the map more time.
// myst's Titan 2 plugin (2.0) from the old Hub, with its chat lines through titan-chattag (#1729): the tag, the
// colours and the voter's name loadout. Same commands, cvars and phrases (extendmap.phrases.txt).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <titan/common/tag>

ConVar g_cvMinutes;
ConVar g_cvMaxExtends;
ConVar g_cvMinPlayers;
ConVar g_cvShare;
ConVar g_cvRound;
int g_iVotes;
int g_iExtends;
bool g_bVoted[MAXPLAYERS + 1];

public Plugin myinfo =
{
	name = "Titan 2 - Vote Extend",
	author = "myst",
	description = "Players vote for more time on the map",
	version = "2.1",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	LoadTranslations("extendmap.phrases");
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
	if (g_bVoted[client])
	{
		g_bVoted[client] = false;
		g_iVotes--;
	}
	int players = CountPlayers(client);
	if (g_iVotes > 0 && players >= g_cvMinPlayers.IntValue && g_iVotes >= VotesNeeded(players))
	{
		ExtendCurrentMap();
	}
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
	int players = CountPlayers();
	if (players < g_cvMinPlayers.IntValue)
	{
		PrintToChat(client, "%s%t", TITAN_TAG, "Min Players To Extend");
		return;
	}
	if (g_iExtends >= g_cvMaxExtends.IntValue)
	{
		PrintToChat(client, "%s%t", TITAN_TAG, "Max Extends Reached");
		return;
	}
	int needed = VotesNeeded(players);
	if (g_bVoted[client])
	{
		PrintToChat(client, "%s%t", TITAN_TAG, "Already Voted for Extend", g_iVotes, needed);
		return;
	}
	g_bVoted[client] = true;
	g_iVotes++;
	char name[MAX_NAME_LENGTH];
	GetClientName(client, name, sizeof(name));
	PrintToChatAll("%s%t", TITAN_TAG_NAMES, "Vote for Extend Accepted", name, g_iVotes, needed);
	if (g_iVotes >= needed)
	{
		ExtendCurrentMap();
	}
}

void ExtendCurrentMap()
{
	int minutes = g_cvMinutes.IntValue;
	PrintToChatAll("%s%t", TITAN_TAG, "Current Map Extended", minutes);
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
}

void ResetVotes()
{
	g_iVotes = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		g_bVoted[i] = false;
	}
}

int VotesNeeded(int players)
{
	return RoundToCeil(float(players) * g_cvShare.FloatValue);
}

int CountPlayers(int leaving = 0)
{
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i != leaving && IsClientInGame(i) && !IsFakeClient(i))
		{
			count++;
		}
	}
	return count;
}
