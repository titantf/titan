// GameVoting: !voteban, !votekick and !votemute, a menu of players and a share of
// the server's players needed. Written for titan (#1408) in place of Neatek's
// GameVoting 1.9.3 binary, which counted AFK players: here only active players
// and their votes count, and the count is made again when somebody goes AFK,
// comes back or leaves. Same commands, cvars and phrases; its public votes
// (gamevoting_startvote_*) and ban reasons are not here, they were off.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/common/tag>
#include <titan/common/hold-file>
#undef REQUIRE_PLUGIN
#define TITAN_AFK_WATCH
#include <titan/afk>
#define REQUIRE_PLUGIN

#define VOTE_BAN 0
#define VOTE_KICK 1
#define VOTE_MUTE 2
#define VOTE_KINDS 3
#define VOTE_LEAST 3   // one or two players alone punish nobody

static const char KINDS[][] = { "ban", "kick", "mute" };

ConVar g_cvEnable;
ConVar g_cvPlayers;
ConVar g_cvFlag;
ConVar g_cvRootFlag;
ConVar g_cvOn[VOTE_KINDS];
ConVar g_cvTime[VOTE_KINDS];
ConVar g_cvPercent[VOTE_KINDS];
int g_iVote[VOTE_KINDS][MAXPLAYERS + 1];   // Steam account voted against, 0 none: leaving and coming back clears nothing
StringMap g_KickedUntil;                   // Steam ID -> { unix time }, also in a file: a plugin update must not end a kick

public Plugin myinfo =
{
	name = "GameVoting",
	author = "Titan, after Neatek",
	description = "Vote ban, kick and mute; AFK players do not count",
	version = "2.0.1",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	LoadTranslations("gamevoting.phrases");
	g_cvEnable = CreateConVar("gamevoting_enable", "1", "Enable or disable plugin", _, true, 0.0, true, 1.0);
	g_cvPlayers = CreateConVar("gamevoting_players", "8", "Players on the server needed for a vote", _, true, 0.0);
	g_cvFlag = CreateConVar("gamevoting_immunity_flag", "a", "Immunity flag from all votes, empty for none");
	g_cvRootFlag = CreateConVar("gamevoting_immunity_zflag", "1", "Immunity for admin flag z", _, true, 0.0, true, 1.0);
	g_cvOn[VOTE_BAN] = CreateConVar("gamevoting_voteban", "1", "Enable or disable voteban", _, true, 0.0, true, 1.0);
	g_cvOn[VOTE_KICK] = CreateConVar("gamevoting_votekick", "1", "Enable or disable votekick", _, true, 0.0, true, 1.0);
	g_cvOn[VOTE_MUTE] = CreateConVar("gamevoting_votemute", "1", "Enable or disable votemute", _, true, 0.0, true, 1.0);
	g_cvTime[VOTE_BAN] = CreateConVar("gamevoting_voteban_delay", "120", "Ban duration in minutes", _, true, 1.0);
	g_cvTime[VOTE_KICK] = CreateConVar("gamevoting_votekick_delay", "20", "Kick duration in seconds", _, true, 0.0);
	g_cvTime[VOTE_MUTE] = CreateConVar("gamevoting_votemute_delay", "120", "Mute duration in minutes", _, true, 1.0);
	g_cvPercent[VOTE_BAN] = CreateConVar("gamevoting_voteban_percent", "80", "Percent of active players needed for a ban", _, true, 1.0, true, 100.0);
	g_cvPercent[VOTE_KICK] = CreateConVar("gamevoting_votekick_percent", "80", "Percent of active players needed for a kick", _, true, 1.0, true, 100.0);
	g_cvPercent[VOTE_MUTE] = CreateConVar("gamevoting_votemute_percent", "75", "Percent of active players needed for a mute", _, true, 1.0, true, 100.0);
	AutoExecConfig(true, "gamevoting");
	g_KickedUntil = new StringMap();
	HoldFile_Load(g_KickedUntil, "votekick", 1, 0);
	for (int kind = 0; kind < VOTE_KINDS; kind++)
	{
		char command[16];
		Format(command, sizeof(command), "sm_vote%s", KINDS[kind]);
		AddCommandListener(Command_StaffVote, command);
	}
	LogMessage("Loaded: AFK players do not count in vote ban, kick and mute.");
}

public void OnClientPostAdminCheck(int client)
{
	char steam[32];
	int until[1];
	if (IsFakeClient(client) || !GetClientAuthId(client, AuthId_Steam2, steam, sizeof(steam))
		|| !g_KickedUntil.GetArray(steam, until, sizeof(until)))
	{
		return;
	}
	if (until[0] > GetTime())
	{
		KickClient(client, "Kicked by a player vote (wait: %d sec)", until[0] - GetTime());
		return;
	}
	g_KickedUntil.Remove(steam);
}

public void OnClientDisconnect(int client)
{
	for (int kind = 0; kind < VOTE_KINDS; kind++)
	{
		g_iVote[kind][client] = 0;
	}
	RequestFrame(Frame_Recount);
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

/** "votekick", "!votekick" or "/votekick" in chat. Its console command is a staff vote: Command_StaffVote. */
public Action OnClientSayCommand(int client, const char[] command, const char[] sArgs)
{
	int start = sArgs[0] == '!' || sArgs[0] == '/' ? 1 : 0;
	if (client < 1 || strncmp(sArgs[start], "vote", 4, false) != 0)
	{
		return Plugin_Continue;
	}
	for (int kind = 0; kind < VOTE_KINDS; kind++)
	{
		if (StrEqual(sArgs[start + 4], KINDS[kind], false))
		{
			OpenVote(client, kind);
		}
	}
	return Plugin_Continue;
}

/**
 * "sm_votekick" is the staff vote of basevotes, and "!votekick" in chat runs it too: a player read that they have no
 * access, next to the menu. They get only the menu, also with a name behind it or from the console.
 */
public Action Command_StaffVote(int client, const char[] command, int args)
{
	if (client < 1 || !IsClientInGame(client) || !g_cvEnable.BoolValue || CheckCommandAccess(client, command, ADMFLAG_VOTE))
	{
		return Plugin_Continue;
	}
	for (int kind = 0; kind < VOTE_KINDS; kind++)
	{
		if (!StrEqual(command[7], KINDS[kind], false) || !g_cvOn[kind].BoolValue)
		{
			continue;
		}
		if (args > 0 || GetCmdReplySource() != SM_REPLY_TO_CHAT) // the bare word in chat: OnClientSayCommand
		{
			OpenVote(client, kind);
		}
		return Plugin_Stop;
	}
	return Plugin_Continue;
}

/** <titan/chat>: "!votekick" is no wrong command. */
public Action TitanChat_OnUnknownCommand(int client, const char[] word, const char[] line)
{
	for (int kind = 0; kind < VOTE_KINDS; kind++)
	{
		if (strncmp(word, "vote", 4) == 0 && StrEqual(word[4], KINDS[kind]))
		{
			return Plugin_Handled;
		}
	}
	return Plugin_Continue;
}

void OpenVote(int client, int kind)
{
	if (!g_cvEnable.BoolValue || !g_cvOn[kind].BoolValue || !IsClientInGame(client))
	{
		return;
	}
	TitanAfk_Touch(client);
	int afk;
	int players = TitanAfk_Count(afk);
	// A limit of the server, not a vote: AFK players are on the server too.
	if (players + afk < g_cvPlayers.IntValue)
	{
		PrintToChat(client, "%s%t", TITAN_TAG, "gv_min_players", g_cvPlayers.IntValue);
		return;
	}
	Menu menu = new Menu(Menu_Target);
	char title[32];
	Format(title, sizeof(title), "gv_%s_title", KINDS[kind]);
	menu.SetTitle("%T", title, client);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i == client || !IsClientInGame(i) || IsFakeClient(i) || IsImmune(i))
		{
			continue;
		}
		char info[16], label[MAX_NAME_LENGTH + 16];
		Format(info, sizeof(info), "%d %d", kind, GetClientUserId(i));
		Format(label, sizeof(label), "%N (%d/%d)", i, CountVotes(kind, Account(i)), VotesNeeded(kind));
		menu.AddItem(info, label);
	}
	if (menu.ItemCount == 0)
	{
		delete menu;
		PrintToChat(client, "%sThere is nobody to vote on.", TITAN_TAG);
		return;
	}
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_Target(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[16], parts[2][12];
		menu.GetItem(item, info, sizeof(info));
		ExplodeString(info, " ", parts, sizeof(parts), sizeof(parts[]));
		int target = GetClientOfUserId(StringToInt(parts[1]));
		if (target > 0 && IsClientInGame(target))
		{
			CastVote(client, target, StringToInt(parts[0]));
		}
		else
		{
			PrintToChat(client, "%sThat player has left.", TITAN_TAG);
		}
	}
	return 0;
}

void CastVote(int client, int target, int kind)
{
	TitanAfk_Touch(client);
	if (IsImmune(target)) // their role can be newer than the menu (#3342)
	{
		PrintToChat(client, "%sYou can't vote against staff.", TITAN_TAG);
		return;
	}
	int account = Account(target);
	if (account == 0)
	{
		PrintToChat(client, "%sSteam does not know that player yet. Try again in a moment.", TITAN_TAG);
		return;
	}
	if (g_iVote[kind][client] == account) // the same vote again is no news for the others
	{
		PrintToChat(client, "%sYou already voted for this: %d of %d votes.", TITAN_TAG, CountVotes(kind, account), VotesNeeded(kind));
		return;
	}
	g_iVote[kind][client] = account;
	int votes = CountVotes(kind, account);
	int needed = VotesNeeded(kind);
	int afk;
	int active = TitanAfk_Count(afk);
	LogMessage("%N voted to %s %N: %d of %d needed (%d active players, %d AFK do not count).", client, KINDS[kind], target, votes, needed, active, afk);
	char phrase[32], voter[MAX_NAME_LENGTH], name[MAX_NAME_LENGTH];
	Format(phrase, sizeof(phrase), "gv_voted_for_%s", KINDS[kind]);
	GetClientName(client, voter, sizeof(voter));
	GetClientName(target, name, sizeof(name));
	PrintToChatAll("%s%t", TITAN_TAG_NAMES, phrase, voter, name, votes, needed);
	Recount();
}

/** The Steam account number, the same after a reconnect; 0 without one. */
int Account(int client)
{
	return GetSteamAccountID(client, false);
}

/** Votes of active players against this Steam account. */
int CountVotes(int kind, int account)
{
	int votes;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (account != 0 && g_iVote[kind][i] == account && IsClientInGame(i) && !TitanAfk_Is(i))
		{
			votes++;
		}
	}
	return votes;
}

/** Percent of the active players, rounded down, and never below three votes. */
int VotesNeeded(int kind)
{
	int afk;
	int needed = TitanAfk_Count(afk) * g_cvPercent[kind].IntValue / 100;
	return needed < VOTE_LEAST ? VOTE_LEAST : needed;
}

/** Act on every vote that is met now. */
void Recount()
{
	if (!g_cvEnable.BoolValue)
	{
		return;
	}
	for (int kind = 0; kind < VOTE_KINDS; kind++)
	{
		for (int target = 1; target <= MaxClients; target++)
		{
			if (!IsClientInGame(target) || IsFakeClient(target) || IsClientInKickQueue(target) || IsImmune(target))
			{
				continue;
			}
			int votes = CountVotes(kind, Account(target));
			if (TitanAfk_Met(votes, VotesNeeded(kind)))
			{
				Punish(target, kind, votes);
			}
		}
	}
}

void Punish(int target, int kind, int votes)
{
	int userid = GetClientUserId(target);
	int account = Account(target);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (g_iVote[kind][i] == account)
		{
			g_iVote[kind][i] = 0;
		}
	}
	int time = g_cvTime[kind].IntValue;
	LogMessage("Vote passed: %s %L with %d votes.", KINDS[kind], target, votes);
	if (kind == VOTE_BAN)
	{
		ServerCommand("sm_ban #%d %d \"Banned by a player vote\"", userid, time);
	}
	else if (kind == VOTE_MUTE)
	{
		ServerCommand("sm_silence #%d %d \"Muted by a player vote\"", userid, time);
	}
	else
	{
		char steam[32];
		if (GetClientAuthId(target, AuthId_Steam2, steam, sizeof(steam)))
		{
			int until[1];
			until[0] = GetTime() + time;
			g_KickedUntil.SetArray(steam, until, sizeof(until));
			HoldFile_Save(g_KickedUntil, "votekick", 1, 0);
		}
		KickClient(target, "Kicked by a player vote (wait: %d sec)", time);
	}
}

bool IsImmune(int client)
{
	char flag[16];
	g_cvFlag.GetString(flag, sizeof(flag));
	if (flag[0] == '\0')
	{
		return false;
	}
	int bits = ReadFlagString(flag);
	int have = GetUserFlagBits(client);
	return (have & bits) == bits || (g_cvRootFlag.BoolValue && (have & ADMFLAG_ROOT) != 0);
}
