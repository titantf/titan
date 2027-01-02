// Vote Mute: staff start a Yes/No vote to mute (voice), gag (chat) or silence (both) one player:
// sm_votemute, sm_votegag, sm_votesilence [player], or "Voting Commands" in the admin menu.
// myst's Titan.TF plugin (1.0) from the old Hub, written again for #1729: its chat lines showed the names of the
// phrases ("Vote Successful") and no name, and a silence only muted. Players' own !votemute: gamevoting.sp.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/common/tag>
#include <titan/common/hold-file>
#include <titan/menu>
#undef REQUIRE_PLUGIN
#include <adminmenu>
#include <basecomm>
#define REQUIRE_PLUGIN

#define KIND_MUTE 0
#define KIND_GAG 1
#define KIND_SILENCE 2
#define KINDS 3
#define VOTE_SECONDS 20
#define OWED_SECONDS 3600   // as long as titan-admin keeps a mute without a length

static const char COMMANDS[][] = { "sm_votemute", "sm_votegag", "sm_votesilence" };
static const char VERBS[][] = { "mute", "gag", "silence" };
static const char DONE[][] = { "muted", "gagged", "silenced" };
static const char TITLES[][] = { "Mute vote", "Gag vote", "Silence vote" };

ConVar g_cvLimit;
TopMenu g_hTopMenu;
TopMenuObject g_Items[KINDS];
int g_iPicking[MAXPLAYERS + 1];   // the kind of vote a staff member picks a player for
int g_iKind;                      // the running vote
int g_iTarget;                    // Steam account: the vote still counts after a reconnect
StringMap g_hOwed;                // Steam account -> { kind, unix time } of a vote that passed while the player was away, also in a file
char g_sTarget[MAX_NAME_LENGTH];

public Plugin myinfo =
{
	name = "Titan.TF - Vote Mute/Silence",
	author = "myst",
	description = "Staff start a vote to mute, gag or silence a player",
	version = "2.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	LoadTranslations("common.phrases");
	g_hOwed = new StringMap();
	HoldFile_Load(g_hOwed, "votemute", 2, 1); // a plugin update must not end them
	g_cvLimit = CreateConVar("sm_votemute_limit", "0.30", "Share of Yes votes needed for a mute, gag or silence vote", _, true, 0.05, true, 1.0);
	RegAdminCmd("sm_votemute", Command_Vote, ADMFLAG_GENERIC, "sm_votemute <player>");
	RegAdminCmd("sm_votegag", Command_Vote, ADMFLAG_GENERIC, "sm_votegag <player>");
	RegAdminCmd("sm_votesilence", Command_Vote, ADMFLAG_GENERIC, "sm_votesilence <player>");
	if (LibraryExists("adminmenu"))
	{
		TopMenu topmenu = GetAdminTopMenu();
		if (topmenu != null)
		{
			OnAdminMenuReady(topmenu);
		}
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, "adminmenu"))
	{
		g_hTopMenu = null;
	}
}

public void OnAdminMenuReady(Handle handle)
{
	TopMenu topmenu = TopMenu.FromHandle(handle);
	if (topmenu == g_hTopMenu)
	{
		return;
	}
	g_hTopMenu = topmenu;
	TopMenuObject category = topmenu.FindCategory(ADMINMENU_VOTINGCOMMANDS);
	if (category == INVALID_TOPMENUOBJECT)
	{
		return;
	}
	for (int kind = 0; kind < KINDS; kind++)
	{
		g_Items[kind] = topmenu.AddItem(COMMANDS[kind], TopMenu_Vote, category, COMMANDS[kind], ADMFLAG_VOTE);
	}
}

public void TopMenu_Vote(TopMenu topmenu, TopMenuAction action, TopMenuObject item, int param, char[] buffer, int maxlength)
{
	int kind = KIND_MUTE;
	while (kind < KINDS - 1 && g_Items[kind] != item)
	{
		kind++;
	}
	if (action == TopMenuAction_DisplayOption)
	{
		strcopy(buffer, maxlength, TITLES[kind]);
	}
	else if (action == TopMenuAction_SelectOption)
	{
		PickPlayer(param, kind);
	}
	else if (action == TopMenuAction_DrawOption)
	{
		buffer[0] = IsNewVoteAllowed() ? ITEMDRAW_DEFAULT : ITEMDRAW_IGNORE;
	}
}

public Action Command_Vote(int client, int args)
{
	char command[32];
	GetCmdArg(0, command, sizeof(command));
	int kind = KIND_MUTE;
	while (kind < KINDS - 1 && !StrEqual(command, COMMANDS[kind], false))
	{
		kind++;
	}
	if (!CanStart(client))
	{
		return Plugin_Handled;
	}
	if (args < 1)
	{
		if (client == 0)
		{
			ReplyToCommand(client, "Usage: %s <player>", COMMANDS[kind]);
			return Plugin_Handled;
		}
		PickPlayer(client, kind);
		return Plugin_Handled;
	}
	char arg[64];
	GetCmdArg(1, arg, sizeof(arg));
	int target = FindTarget(client, arg, true);
	if (target != -1)
	{
		StartVote(client, target, kind);
	}
	return Plugin_Handled;
}

bool CanStart(int client)
{
	if (IsVoteInProgress())
	{
		ReplyToCommand(client, "%s%t", TITAN_TAG_PLAIN, "Vote in Progress");
		return false;
	}
	int delay = CheckVoteDelay();
	if (delay > 0)
	{
		ReplyToCommand(client, "%sYou can start the next vote in %d %s.", TITAN_TAG_PLAIN, delay, delay == 1 ? "second" : "seconds");
		return false;
	}
	return true;
}

void PickPlayer(int client, int kind)
{
	g_iPicking[client] = kind;
	Menu menu = new Menu(Menu_Player);
	menu.SetTitle("%s: select a player\n \n", TITLES[kind]);
	menu.ExitBackButton = g_hTopMenu != null;
	AddTargetsToMenu2(menu, client, COMMAND_FILTER_NO_BOTS);
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_Player(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel)
	{
		if (item == MenuCancel_ExitBack && g_hTopMenu != null)
		{
			g_hTopMenu.Display(client, TopMenuPosition_LastCategory);
		}
	}
	else if (action == MenuAction_Select)
	{
		char info[32];
		menu.GetItem(item, info, sizeof(info));
		int target = GetClientOfUserId(StringToInt(info));
		if (target == 0 || !IsClientInGame(target))
		{
			PrintToChat(client, "%s%t", TITAN_TAG, "Player no longer available");
		}
		else if (!CanUserTarget(client, target))
		{
			PrintToChat(client, "%s%t", TITAN_TAG, "Unable to target");
		}
		else
		{
			// A menu pick counts as a console command: the answers have to go to chat.
			ReplySource old = SetCmdReplySource(SM_REPLY_TO_CHAT);
			if (CanStart(client))
			{
				StartVote(client, target, g_iPicking[client]);
			}
			SetCmdReplySource(old);
		}
	}
	return 0;
}

void StartVote(int client, int target, int kind)
{
	int account = GetSteamAccountID(target, false);
	if (account == 0)
	{
		ReplyToCommand(client, "%sSteam does not know that player yet. Try again in a moment.", TITAN_TAG_PLAIN);
		return;
	}
	Menu menu = new Menu(Menu_Vote);
	GetClientName(target, g_sTarget, sizeof(g_sTarget));
	menu.SetTitle("%s: %s?", TITLES[kind], g_sTarget);
	Titan_MenuOffWeapons(menu);
	menu.AddItem("yes", "Yes");
	menu.AddItem("no", "No");
	menu.ExitButton = false;
	g_iKind = kind;
	g_iTarget = account;
	if (!menu.DisplayVoteToAll(VOTE_SECONDS))
	{
		delete menu;
		ReplyToCommand(client, "%sThe vote could not start.", TITAN_TAG_PLAIN);
		return;
	}
	LogAction(client, target, "\"%L\" initiated a %s vote against \"%L\"", client, VERBS[kind], target);
	PrintToChatAll("%s%N started a vote to %s %N.", TITAN_TAG_NAMES, client, VERBS[kind], target);
}

public int Menu_Vote(Menu menu, MenuAction action, int param1, int param2)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_VoteCancel)
	{
		if (param1 == VoteCancel_NoVotes)
		{
			PrintToChatAll("%sNobody voted.", TITAN_PLAIN);
		}
	}
	else if (action == MenuAction_VoteEnd)
	{
		int votes;
		int total;
		GetMenuVoteInfo(param2, votes, total);
		bool won = param1 == TITAN_MENU_OFF_KEYS; // Yes is the first item after the blank keys
		int yes = won ? votes : total - votes;
		float share = total > 0 ? float(yes) / float(total) : 0.0;
		EndVote(won && share >= g_cvLimit.FloatValue, RoundToNearest(share * 100.0), total);
	}
	return 0;
}

void EndVote(bool passed, int percent, int total)
{
	if (!passed)
	{
		LogAction(-1, -1, "Vote to %s %s failed.", VERBS[g_iKind], g_sTarget);
		PrintToChatAll("%sThe vote to %s %s failed: %d%% Yes of %d %s.", TITAN_TAG_NAMES, VERBS[g_iKind], g_sTarget, percent, total,
			total == 1 ? "vote" : "votes");
		return;
	}
	int target = FindAccount(g_iTarget);
	if (target == 0)
	{
		char key[16];
		int owed[2];
		IntToString(g_iTarget, key, sizeof(key));
		owed[0] = g_iKind;
		owed[1] = GetTime() + OWED_SECONDS;
		g_hOwed.SetArray(key, owed, sizeof(owed));
		HoldFile_Save(g_hOwed, "votemute", 2, 1);
		LogAction(-1, -1, "Vote to %s %s passed, but the player left.", VERBS[g_iKind], g_sTarget);
		PrintToChatAll("%sThe vote passed, but %s left the server. Back within an hour, they are %s.", TITAN_PLAIN, g_sTarget, DONE[g_iKind]);
		return;
	}
	Punish(target, g_iKind);
	PrintToChatAll("%s%N is %s: %d%% Yes of %d %s.", TITAN_TAG_NAMES, target, DONE[g_iKind], percent, total, total == 1 ? "vote" : "votes");
}

/** The vote passed while they were away: leaving during a vote does not get anybody out of it. */
public void OnClientPostAdminCheck(int client)
{
	char key[16];
	int owed[2];
	IntToString(GetSteamAccountID(client, false), key, sizeof(key));
	if (IsFakeClient(client) || !g_hOwed.GetArray(key, owed, sizeof(owed)))
	{
		return;
	}
	g_hOwed.Remove(key);
	HoldFile_Save(g_hOwed, "votemute", 2, 1);
	if (owed[1] > GetTime())
	{
		Punish(client, owed[0]);
		PrintToChatAll("%s%N is %s: the vote passed while they were away.", TITAN_TAG_NAMES, client, DONE[owed[0]]);
	}
}

void Punish(int target, int kind)
{
	if (kind != KIND_GAG)
	{
		BaseComm_SetClientMute(target, true);
	}
	if (kind != KIND_MUTE)
	{
		BaseComm_SetClientGag(target, true);
	}
	LogAction(-1, target, "Vote to %s passed, %s \"%L\"", VERBS[kind], DONE[kind], target);
}

/** The player in game with this Steam account, 0 none. */
int FindAccount(int account)
{
	for (int i = 1; i <= MaxClients; i++)
	{
		if (account != 0 && IsClientInGame(i) && !IsFakeClient(i) && GetSteamAccountID(i, false) == account)
		{
			return i;
		}
	}
	return 0;
}
