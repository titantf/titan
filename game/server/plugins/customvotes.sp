// Custom Votes: Yes/No votes that switch a cvar, one per section of configs/customvotes.cfg, called with their
// chat word (!votemoneyregen on the MvM servers) or from !votemenu.
// Written for titan (#1729) in place of ReFlexPoison's Custom Votes 1.9.3 binary, whose chat lines titan-chattag
// could not see. Same commands, phrases and config keys for the "simple" votes with "vote" "1", the only kind here.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/common/tag>
#include <titan/menu>
#undef REQUIRE_PLUGIN
#include <titan/afk>
#define REQUIRE_PLUGIN

#define CONFIG "configs/customvotes.cfg"
#define VOTE_SECONDS 30
#define LINE 255

enum struct Vote
{
	char name[56];
	char trigger[32];
	char cvar[64];
	char command[LINE];
	char start[LINE];   // chat lines: a player starts it, votes, it passes, it fails
	char cast[LINE];
	char pass[LINE];
	char fail[LINE];
	float ratio;
	int minimum;
}

ArrayList g_hVotes;
int g_iCurrent = -1;            // the running vote
bool g_bYes[MAXPLAYERS + 1];
bool g_bAsked[MAXPLAYERS + 1];  // had the menu of the running or last vote: who joins later can not vote

public Plugin myinfo =
{
	name = "Custom Votes Redux",
	author = "Titan, after ReFlexPoison",
	description = "Yes/No votes that switch a cvar",
	version = "2.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	LoadTranslations("core.phrases");
	LoadTranslations("common.phrases");
	LoadTranslations("customvotes.phrases");
	g_hVotes = new ArrayList(sizeof(Vote));
	RegAdminCmd("sm_customvotes_reload", Command_Reload, ADMFLAG_CONFIG, "Read configs/customvotes.cfg again");
	RegConsoleCmd("sm_votemenu", Command_VoteMenu, "Open the vote menu");
}

public void OnMapStart()
{
	Config_Load();
}

public void OnClientDisconnect(int client)
{
	g_bYes[client] = false;
	g_bAsked[client] = false;
}

void Config_Load()
{
	g_hVotes.Clear();
	g_iCurrent = -1;
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), CONFIG);
	KeyValues kv = new KeyValues("Custom Votes");
	if (!kv.ImportFromFile(path) || !kv.GotoFirstSubKey())
	{
		delete kv;
		LogError("No votes: %s is missing or empty.", CONFIG);
		return;
	}
	do
	{
		Vote vote;
		char type[16];
		kv.GetSectionName(vote.name, sizeof(vote.name));
		kv.GetString("type", type, sizeof(type));
		if (!StrEqual(type, "simple") || kv.GetNum("vote") != 1)
		{
			LogError("Vote \"%s\" left out: only \"type\" \"simple\" with \"vote\" \"1\" works.", vote.name);
			continue;
		}
		kv.GetString("chattrigger", vote.trigger, sizeof(vote.trigger));
		kv.GetString("cvar", vote.cvar, sizeof(vote.cvar));
		kv.GetString("command", vote.command, sizeof(vote.command));
		kv.GetString("start_notify", vote.start, sizeof(vote.start));
		kv.GetString("call_notify", vote.cast, sizeof(vote.cast));
		kv.GetString("pass_notify", vote.pass, sizeof(vote.pass));
		kv.GetString("fail_notify", vote.fail, sizeof(vote.fail));
		vote.ratio = kv.GetFloat("ratio");
		vote.minimum = kv.GetNum("minimum");
		g_hVotes.PushArray(vote);
	}
	while (kv.GotoNextKey());
	delete kv;
	LogMessage("%d votes in %s.", g_hVotes.Length, CONFIG);
}

public Action Command_Reload(int client, int args)
{
	Config_Load();
	ReplyToCommand(client, "%s%d votes in %s.", TITAN_TAG_PLAIN, g_hVotes.Length, CONFIG);
	return Plugin_Handled;
}

public Action Command_VoteMenu(int client, int args)
{
	if (client < 1)
	{
		ReplyToCommand(client, "%sThis command is for players in the game.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	Menu menu = new Menu(Menu_Votes);
	menu.SetTitle("Vote Menu\n \n");
	for (int i = 0; i < g_hVotes.Length; i++)
	{
		Vote vote;
		g_hVotes.GetArray(i, vote);
		char name[56];
		strcopy(name, sizeof(name), vote.name);
		Fill_OnOff(vote, name, sizeof(name));
		char index[8];
		IntToString(i, index, sizeof(index));
		menu.AddItem(index, name);
	}
	menu.Display(client, VOTE_SECONDS);
	return Plugin_Handled;
}

public int Menu_Votes(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char index[8];
		menu.GetItem(item, index, sizeof(index));
		StartVote(client, StringToInt(index));
	}
	return 0;
}

/** A vote's chat word, with or without "!" or "/". */
public Action OnClientSayCommand(int client, const char[] command, const char[] sArgs)
{
	int start = sArgs[0] == '!' || sArgs[0] == '/' ? 1 : 0;
	if (client < 1 || !IsClientInGame(client) || sArgs[start] == '\0')
	{
		return Plugin_Continue;
	}
	for (int i = 0; i < g_hVotes.Length; i++)
	{
		Vote vote;
		g_hVotes.GetArray(i, vote);
		if (StrEqual(sArgs[start], vote.trigger, false))
		{
			StartVote(client, i);
			break;
		}
	}
	return Plugin_Continue;
}

/** <titan/chat>: a vote's word is no wrong command. */
public Action TitanChat_OnUnknownCommand(int client, const char[] word, const char[] line)
{
	for (int i = 0; i < g_hVotes.Length; i++)
	{
		Vote vote;
		g_hVotes.GetArray(i, vote);
		if (StrEqual(line[1], vote.trigger, false))
		{
			return Plugin_Handled;
		}
	}
	return Plugin_Continue;
}

void StartVote(int client, int index)
{
	if (index >= g_hVotes.Length)
	{
		return;
	}
	TitanAfk_Touch(client);
	if (IsVoteInProgress())
	{
		PrintToChat(client, "%s%t", TITAN_TAG, "Vote in Progress");
		return;
	}
	int wait = CheckVoteDelay();
	if (wait > 0)
	{
		PrintToChat(client, "%s%t", TITAN_TAG, "Vote Delay", wait);
		return;
	}
	Vote vote;
	g_hVotes.GetArray(index, vote);
	int players[MAXPLAYERS + 1];
	int total = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		g_bYes[i] = false;
		g_bAsked[i] = IsClientInGame(i) && !IsFakeClient(i);
		if (g_bAsked[i])
		{
			players[total++] = i;
		}
	}
	if (total == 0 || total < vote.minimum)
	{
		PrintToChat(client, "%s%t", TITAN_TAG, "Not Enough Valid Clients");
		return;
	}
	char name[56];
	strcopy(name, sizeof(name), vote.name);
	Fill_OnOff(vote, name, sizeof(name));
	Menu menu = new Menu(Menu_YesNo);
	menu.SetTitle("%s", name);
	Titan_MenuOffWeapons(menu); // nobody votes with a weapon key
	menu.ExitButton = false;
	menu.AddItem("yes", "Yes");
	menu.AddItem("no", "No");
	if (!menu.DisplayVote(players, total, VOTE_SECONDS))
	{
		delete menu;
		return;
	}
	g_iCurrent = index;
	Say(vote, vote.start, client, true);
}

public int Menu_YesNo(Menu menu, MenuAction action, int param1, int param2)
{
	if (action == MenuAction_End)
	{
		delete menu;
		return 0;
	}
	if (g_iCurrent < 0 || g_iCurrent >= g_hVotes.Length)
	{
		return 0;
	}
	Vote vote;
	g_hVotes.GetArray(g_iCurrent, vote);
	if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(param2, info, sizeof(info));
		g_bYes[param1] = StrEqual(info, "yes");
		Say(vote, vote.cast, param1, g_bYes[param1]);
	}
	else if (action == MenuAction_VoteCancel)
	{
		g_iCurrent = -1;
		if (param1 == VoteCancel_NoVotes)
		{
			Say(vote, vote.fail, 0, false);
		}
	}
	else if (action == MenuAction_VoteEnd)
	{
		g_iCurrent = -1;
		if (CountYes() < VotesNeeded(vote))
		{
			Say(vote, vote.fail, 0, false);
			return 0;
		}
		Say(vote, vote.pass, 0, true);
		if (vote.command[0] != '\0')
		{
			char command[LINE];
			strcopy(command, sizeof(command), vote.command);
			ReplaceString(command, sizeof(command), "{On|Off}", IsOn(vote) ? "0" : "1", false);
			ServerCommand("%s", command);
		}
	}
	return 0;
}

/** One chat line of the config for everybody; titan-chattag puts in the tag, the colours and the name loadout. */
void Say(Vote vote, const char[] format, int client, bool yes)
{
	if (format[0] == '\0')
	{
		return;
	}
	char line[LINE];
	char value[MAX_NAME_LENGTH];
	strcopy(line, sizeof(line), format);
	Fill_OnOff(vote, line, sizeof(line));
	ReplaceString(line, sizeof(line), "{Yes|No}", yes ? "Yes" : "No", true);
	ReplaceString(line, sizeof(line), "{yes|no}", yes ? "yes" : "no", true);
	IntToString(CountYes(), value, sizeof(value));
	ReplaceString(line, sizeof(line), "{VOTE_AMOUNT}", value, false);
	IntToString(VotesNeeded(vote), value, sizeof(value));
	ReplaceString(line, sizeof(line), "{VOTE_REQUIRED}", value, false);
	if (client > 0)
	{
		GetClientName(client, value, sizeof(value));
		ReplaceString(line, sizeof(line), "{VOTER_NAME}", value, false);
	}
	PrintToChatAll("%s%s", TITAN_TAG_NAMES, line);
}

/** What the vote does: "{On|Off}" is Off while the vote's cvar is on. */
void Fill_OnOff(Vote vote, char[] text, int size)
{
	bool on = IsOn(vote);
	ReplaceString(text, size, "{On|Off}", on ? "Off" : "On", true);
	ReplaceString(text, size, "{on|off}", on ? "off" : "on", true);
}

bool IsOn(Vote vote)
{
	ConVar cvar = FindConVar(vote.cvar);
	return cvar != null && cvar.BoolValue;
}

/** Yes votes of active players: AFK players have no weight in a vote (#1408). */
int CountYes()
{
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (g_bYes[i] && IsClientInGame(i) && !TitanAfk_Is(i))
		{
			count++;
		}
	}
	return count;
}

/** Of the active players who got the vote. */
int VotesNeeded(Vote vote)
{
	int active = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (g_bAsked[i] && IsClientInGame(i) && !TitanFarmTarget_Is(i) && !TitanAfk_Is(i))
		{
			active++;
		}
	}
	int needed = TitanAfk_Needed(active, vote.ratio);
	if (needed < vote.minimum)
	{
		needed = vote.minimum;
	}
	return needed < 1 ? 1 : needed;
}
