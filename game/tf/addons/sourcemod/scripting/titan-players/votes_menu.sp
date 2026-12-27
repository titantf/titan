// titan-players: !votes, voting on community votes in game (#117).
//   list -> one vote with its options -> confirm (votes_cast.sp) -> its results
// The website has the rules: one ballot per account on a vote, wherever it is
// cast, and it cannot be changed. The server takes the account from the SteamID
// of a player on this server; results are hidden until the player has voted.
// On a multiple choice vote the options are ticked first. What a menu cannot
// show or do (the text and pictures of a vote, its discussion, extra votes with
// voting tickets) is on its page: the first row of a vote opens /votes/<id>.
// A server that may not read player data gets the website's board instead.

#include <titan/menu>
#include <titan/common/wrap>

/** Bytes of one option row, and of the question above the rows: a menu shows 511 bytes in all. */
#define VOTE_ROW_LEN 40
#define VOTE_TITLE_LEN 112

#define VOTE_INFO_PAGE "page"
#define VOTE_INFO_CAST "cast"
#define VOTE_INFO_NEXT "next"

enum struct VoteMenuOption
{
	char id[32];
	char text[256];
	int percent;
	bool picked; // ticked now, or in the ballot the player cast
}

/** The vote a player looks at. */
enum struct VoteMenuView
{
	char id[32];
	char title[VOTE_TITLE_LEN]; // wrapped
	bool more;
	bool multiple;
	bool open;
	bool voted;
	bool results;
	int voters;
	ArrayList options; // VoteMenuOption
}

VoteMenuView g_Vote[MAXPLAYERS + 1];
/** The vote that is being loaded (the loading panel's Retry). */
char g_sVoteAsked[MAXPLAYERS + 1][32];
/** First row of the page of options the player was on (#1915). */
int g_iVoteFirst[MAXPLAYERS + 1];
static int g_iVotesFirst[MAXPLAYERS + 1];                    // the same in the list of votes
static char g_sVotesTyped[MAXPLAYERS + 1][TITAN_SEARCH_LEN]; // the text the list shows the hits of

void VotesMenu_Init()
{
	RegConsoleCmd("sm_votes", Command_Votes, "Vote in the open community votes, or find one: sm_votes [name]");
}

void VotesMenu_OnDisconnect(int client)
{
	delete g_Vote[client].options;
	g_Vote[client].id[0] = '\0';
	g_sVoteAsked[client][0] = '\0';
	g_iVoteFirst[client] = 0;
	g_iVotesFirst[client] = 0;
	g_sVotesTyped[client][0] = '\0';
	VotesCast_OnDisconnect(client);
}

public Action Command_Votes(int client, int args)
{
	if (Players_IsHuman(client))
	{
		Lists_Typed(args, g_sVotesTyped[client], sizeof(g_sVotesTyped[]));
		g_iVotesFirst[client] = 0;
		VotesMenu_AskList(client);
	}
	return Plugin_Handled;
}

/* ---------------------------------- list ----------------------------------- */

void VotesMenu_AskList(int client)
{
	char steamId[24], path[64];
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Motd_OpenSite(client, "/forum/votes");
		return;
	}
	Format(path, sizeof(path), "/players/%s/votes", steamId);
	Titan_ShowLoading(client, "Loading the votes");
	Titan_LoadingRetry(client, VotesMenu_RetryList);
	TitanAPI_Get(path, null, VotesMenu_OnList, GetClientUserId(client));
}

static void VotesMenu_RetryList(int client, any data)
{
	VotesMenu_AskList(client);
}

public void VotesMenu_OnList(int status, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || !Titan_HideLoading(client))
	{
		return;
	}
	if (status == 403 || status == 404)
	{
		// This server may not ask for a player, or titan.tf does not know the menu yet.
		Motd_OpenSite(client, "/forum/votes");
		return;
	}
	JSONArray items = status == 200 && body != null
		? view_as<JSONArray>(view_as<JSONObject>(body).Get("items")) : null;
	if (items == null)
	{
		Titan_LoadingFailed(client, "The votes can not be loaded now.");
		return;
	}
	ArrayList ids = new ArrayList(ByteCountToCells(32));
	ArrayList names = new ArrayList(ByteCountToCells(128));
	ArrayList rows = new ArrayList(ByteCountToCells(80));
	VotesCast_NextClear(client);
	for (int i = 0; i < items.Length; i++)
	{
		JSONObject vote = view_as<JSONObject>(items.Get(i));
		char id[32], title[128], row[80];
		vote.GetString("id", id, sizeof(id));
		vote.GetString("title", title, sizeof(title));
		bool voted = vote.GetBool("voted");
		delete vote;
		TitanAPI_SanitizeRemoteText(title, sizeof(title));
		TitanMenu_Fit(row, sizeof(row), title, voted ? TITAN_MENU_WIDTH - 8 : TITAN_MENU_WIDTH);
		if (voted)
		{
			StrCat(row, sizeof(row), " (voted)");
		}
		ids.PushString(id);
		VotesCast_NextAdd(client, id, voted);
		rows.PushString(row);
		ReplaceString(title, sizeof(title), "|", " "); // splits names in a search
		names.PushString(title);
	}
	delete items;
	VotesMenu_ShowList(client, ids, names, rows);
	delete ids;
	delete names;
	delete rows;
}

/** The votes that fit the typed text: one opens at once, none is said in chat before the whole list. */
static void VotesMenu_ShowList(int client, ArrayList ids, ArrayList names, ArrayList rows)
{
	char id[32], row[80], title[TITAN_MENU_WIDTH * 4 + 4];
	ArrayList hits = new ArrayList();
	int found = 0;
	if (g_sVotesTyped[client][0] != '\0')
	{
		found = Lists_Find(names, g_sVotesTyped[client], hits);
		if (found == 0)
		{
			Players_Reply(client, "No open vote is called %s%s%s.", C_BLUE, g_sVotesTyped[client], C_WHITE);
		}
		else if (found == 1)
		{
			ids.GetString(hits.Get(0), g_sVoteAsked[client], sizeof(g_sVoteAsked[]));
		}
		if (found <= 1)
		{
			g_sVotesTyped[client][0] = '\0'; // Back shows the whole list
		}
	}
	if (found == 1)
	{
		delete hits;
		VotesMenu_AskVote(client);
		return;
	}
	Menu menu = new Menu(Menu_VotesList);
	if (found > 1)
	{
		Lists_Row(title, sizeof(title), "Votes -> ", g_sVotesTyped[client], "");
		TitanMenu_SetTitle(menu, title, "Pick a vote to see its options.");
	}
	else
	{
		TitanMenu_SetTitle(menu, "Votes", ids.Length > 0 ? "Pick a vote to see its options." : "No vote is open right now.");
	}
	int count = found > 1 ? found : ids.Length;
	for (int i = 0; i < count; i++)
	{
		int index = found > 1 ? hits.Get(i) : i;
		ids.GetString(index, id, sizeof(id));
		rows.GetString(index, row, sizeof(row));
		menu.AddItem(id, row);
	}
	delete hits;
	menu.AddItem(VOTE_INFO_PAGE, "All votes on titan.tf");
	menu.ExitBackButton = true;
	menu.DisplayAt(client, Lists_First(g_iVotesFirst[client], menu.ItemCount), MENU_TIME_FOREVER);
}

public int Menu_VotesList(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char info[32];
			menu.GetItem(item, info, sizeof(info));
			g_iVotesFirst[client] = menu.Selection;
			if (StrEqual(info, VOTE_INFO_PAGE))
			{
				Motd_OpenSite(client, "/forum/votes");
				VotesMenu_AskList(client);
				return 0;
			}
			strcopy(g_sVoteAsked[client], sizeof(g_sVoteAsked[]), info);
			VotesMenu_AskVote(client);
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack && g_sVotesTyped[client][0] != '\0')
			{
				// From the hits to every vote.
				g_sVotesTyped[client][0] = '\0';
				g_iVotesFirst[client] = 0;
				VotesMenu_AskList(client);
			}
			else if (item == MenuCancel_ExitBack)
			{
				Today_Show(client);
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}

/* --------------------------------- one vote -------------------------------- */

/** Load and show the vote of g_sVoteAsked. */
void VotesMenu_AskVote(int client)
{
	char steamId[24], path[96];
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Players_Reply(client, "Service temporarily unavailable.");
		return;
	}
	Format(path, sizeof(path), "/players/%s/votes/%s", steamId, g_sVoteAsked[client]);
	Titan_ShowLoading(client, "Loading the vote");
	Titan_LoadingRetry(client, VotesMenu_RetryVote);
	TitanAPI_Get(path, null, VotesMenu_OnVote, GetClientUserId(client));
}

static void VotesMenu_RetryVote(int client, any data)
{
	VotesMenu_AskVote(client);
}

public void VotesMenu_OnVote(int status, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || !Titan_HideLoading(client))
	{
		return;
	}
	if (status == 404)
	{
		Players_Reply(client, "That vote is no longer there.");
		VotesMenu_AskList(client);
		return;
	}
	if (status != 200 || body == null)
	{
		Titan_LoadingFailed(client, "The vote can not be loaded now.");
		return;
	}
	VotesMenu_Read(client, view_as<JSONObject>(body));
	g_iVoteFirst[client] = 0;
	VotesMenu_ShowVote(client);
}

/** Keep the vote of an answer for the menus. */
void VotesMenu_Read(int client, JSONObject vote)
{
	char title[256];
	vote.GetString("id", g_Vote[client].id, sizeof(VoteMenuView::id));
	vote.GetString("title", title, sizeof(title));
	TitanAPI_SanitizeRemoteText(title, sizeof(title));
	Titan_WrapText(title, g_Vote[client].title, sizeof(VoteMenuView::title));
	g_Vote[client].more = vote.GetBool("more");
	g_Vote[client].multiple = vote.GetBool("multiple");
	g_Vote[client].open = vote.GetBool("open");
	g_Vote[client].voted = vote.GetBool("voted");
	g_Vote[client].results = vote.GetBool("results");
	g_Vote[client].voters = vote.GetInt("voters");
	VotesCast_NextDrop(client);
	delete g_Vote[client].options;
	g_Vote[client].options = new ArrayList(sizeof(VoteMenuOption));
	JSONArray options = view_as<JSONArray>(vote.Get("options"));
	if (options == null)
	{
		return;
	}
	for (int i = 0; i < options.Length; i++)
	{
		JSONObject one = view_as<JSONObject>(options.Get(i));
		VoteMenuOption option;
		one.GetString("id", option.id, sizeof(option.id));
		one.GetString("text", option.text, sizeof(option.text));
		TitanAPI_SanitizeRemoteText(option.text, sizeof(option.text));
		option.percent = one.GetInt("percent");
		option.picked = one.GetBool("mine");
		g_Vote[client].options.PushArray(option);
		delete one;
	}
	delete options;
}

/** The player can still vote on it. */
static bool VotesMenu_CanVote(int client)
{
	return g_Vote[client].open && !g_Vote[client].voted;
}

int VotesMenu_Picked(int client)
{
	int picked = 0;
	VoteMenuOption option;
	for (int i = 0; i < g_Vote[client].options.Length; i++)
	{
		g_Vote[client].options.GetArray(i, option);
		if (option.picked)
		{
			picked++;
		}
	}
	return picked;
}

/** The vote of g_Vote: its page, then the options to pick, or the results. */
void VotesMenu_ShowVote(int client)
{
	bool canVote = VotesMenu_CanVote(client);
	char line[64], row[64], info[8];
	if (g_Vote[client].voted)
	{
		Format(line, sizeof(line), "You voted. Players who voted: %d", g_Vote[client].voters);
	}
	else if (!canVote)
	{
		strcopy(line, sizeof(line), "This vote is closed.");
	}
	else
	{
		strcopy(line, sizeof(line), g_Vote[client].multiple ? "Tick your options, then vote." : "Pick your option.");
	}
	Menu menu = new Menu(Menu_Vote);
	Titan_MenuTitle(menu, "Votes\n \n%s\n \n%s", g_Vote[client].title, line);
	if (g_Vote[client].voted || !canVote)
	{
		bool next = VotesCast_HasNext(client);
		menu.AddItem(VOTE_INFO_PAGE, next ? "Results on titan.tf" : "Results on titan.tf\n ");
		if (next)
		{
			menu.AddItem(VOTE_INFO_NEXT, "Next vote\n ");
		}
	}
	else
	{
		menu.AddItem(VOTE_INFO_PAGE, g_Vote[client].more ? "Read more on titan.tf\n " : "Open on titan.tf\n ");
	}
	if (canVote && g_Vote[client].multiple)
	{
		int picked = VotesMenu_Picked(client);
		Format(row, sizeof(row), "Vote (%d ticked)\n ", picked);
		menu.AddItem(VOTE_INFO_CAST, row, picked > 0 ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	}
	VoteMenuOption option;
	for (int i = 0; i < g_Vote[client].options.Length; i++)
	{
		g_Vote[client].options.GetArray(i, option);
		VotesMenu_Row(client, option, canVote, row, sizeof(row));
		IntToString(i, info, sizeof(info));
		menu.AddItem(info, row, canVote ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.DisplayAt(client, Lists_First(g_iVoteFirst[client], menu.ItemCount), MENU_TIME_FOREVER);
}

/** "[x] Option" to tick, "42% Option" as a result; "[x]" is the player's own. */
static void VotesMenu_Row(int client, VoteMenuOption option, bool canVote, char[] out, int maxlen)
{
	char mark[16], text[VOTE_ROW_LEN];
	if (canVote ? g_Vote[client].multiple : g_Vote[client].voted)
	{
		strcopy(mark, sizeof(mark), option.picked ? "[x] " : "[ ] ");
	}
	if (g_Vote[client].results)
	{
		Format(mark, sizeof(mark), "%s%d%% ", mark, option.percent);
	}
	int used = strlen(mark);
	TitanMenu_Fit(text, sizeof(text) - used, option.text, TITAN_MENU_WIDTH - used);
	FormatEx(out, maxlen, "%s%s", mark, text);
}

public int Menu_Vote(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char info[8], path[64];
			menu.GetItem(item, info, sizeof(info));
			g_iVoteFirst[client] = menu.Selection;
			if (StrEqual(info, VOTE_INFO_PAGE))
			{
				Format(path, sizeof(path), "/forum/votes/%s", g_Vote[client].id);
				Motd_OpenSite(client, path);
				VotesMenu_ShowVote(client);
				return 0;
			}
			if (StrEqual(info, VOTE_INFO_NEXT))
			{
				VotesCast_OpenNext(client);
				return 0;
			}
			if (StrEqual(info, VOTE_INFO_CAST))
			{
				VotesCast_Confirm(client);
				return 0;
			}
			VotesMenu_Pick(client, StringToInt(info));
			if (g_Vote[client].multiple)
			{
				VotesMenu_ShowVote(client);
			}
			else
			{
				VotesCast_Confirm(client);
			}
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				VotesMenu_AskList(client);
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}

/** Tick or untick option `index`; without multiple choice it is the only one. */
static void VotesMenu_Pick(int client, int index)
{
	VoteMenuOption option;
	for (int i = 0; i < g_Vote[client].options.Length; i++)
	{
		g_Vote[client].options.GetArray(i, option);
		if (g_Vote[client].multiple)
		{
			if (i != index)
			{
				continue;
			}
			option.picked = !option.picked;
		}
		else
		{
			option.picked = i == index;
		}
		g_Vote[client].options.SetArray(i, option);
	}
}
