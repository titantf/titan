// titan-contracts: the one Contracts menu (#1269, names from #62) with every
// held contract (#1858), and the view of one of them (legacy titan/contract/command.sp,
// contracker_overview.sp, contracker_active.sp). Pages:
// - Daily contracts: titan-quests (!quest), with the side contracts (solo,
//   daily-capped extras) listed from there (sm_contracts side);
// - Campaign contracts: titan-challenges (!challenges);
// - Guild contracts: picked by guild officers on the website;
// - Contract market: the shared offers (offers_list.sp), side ones left out.
// Every old command opens its page: the job and market commands the market,
// !contracts the hub; `sm_contracts <daily|campaign|guild|market|side>` opens
// one page (the other plugins' Back and links use it), any other text searches
// the contracts (search.sp).

#include <titan/common/wrap>
#include <titan/site>

#define CONTRACTS_GUILD_URL "https://titan.tf/guilds"
/** Menu info of a held contract: this, then its run id. */
#define CONTRACT_RUN_ITEM "run:"

void ConTracker_Init()
{
	static const char commands[][] = { "sm_j", "sm_jm", "sm_job", "sm_jobm", "sm_jobmarket", "sm_jobsmarket", "sm_cont", "sm_contract", "sm_contracts", "sm_contracker" };
	for (int i = 0; i < sizeof(commands); i++)
	{
		RegConsoleCmd(commands[i], Command_ConTracker, "Open the contracts menu, or find a contract: sm_contracts [name]");
	}
	// Roleplay maps use sm_jobs for their own job system (legacy g_bIsNotRP).
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	if (StrContains(map, "rp_") == -1)
	{
		RegConsoleCmd("sm_jobs", Command_ConTracker, "Open the contracts menu, or find a contract: sm_contracts [name]");
	}
}

public Action Command_ConTracker(int client, int args)
{
	if (!Contracts_IsHuman(client))
	{
		return Plugin_Handled;
	}
	Search_Reset(client);
	Contracts_ResetPages(client);
	char text[TITAN_SEARCH_LEN];
	GetCmdArgString(text, sizeof(text));
	StripQuotes(text);
	TrimString(text);
	if (text[0] == '\0')
	{
		// The old job board commands (!job, !jobs, !jm, ...) open the market.
		char name[32];
		GetCmdArg(0, name, sizeof(name));
		ConTracker_OpenPage(client, StrContains(name, "sm_j", false) == 0 ? "market" : "");
		return Plugin_Handled;
	}
	static const char pages[][] = { "daily", "campaign", "guild", "market", "side" };
	for (int i = 0; i < sizeof(pages); i++)
	{
		if (StrEqual(text, pages[i], false))
		{
			ConTracker_OpenPage(client, text);
			return Plugin_Handled;
		}
	}
	Search_Open(client, text);
	return Plugin_Handled;
}

/** Open one page of the Contracts menu by name; anything else opens the hub. */
void ConTracker_OpenPage(int client, const char[] page)
{
	if (StrEqual(page, "daily", false) && CommandExists("sm_quest"))
	{
		FakeClientCommand(client, "sm_quest");
	}
	else if (StrEqual(page, "campaign", false) && CommandExists("sm_challenges"))
	{
		FakeClientCommand(client, "sm_challenges");
	}
	else if (StrEqual(page, "guild", false))
	{
		ConTracker_Guild(client);
	}
	else if (StrEqual(page, "market", false))
	{
		if (ConTracker_Ready(client))
		{
			g_iFirst[client][CONTRACT_VIEW_AUTHORS] = 0;
			Offers_Authors(client);
		}
	}
	else if (StrEqual(page, "side", false))
	{
		if (ConTracker_Ready(client))
		{
			Offers_Side(client);
		}
	}
	else
	{
		ConTracker_Open(client);
	}
}

bool ConTracker_Ready(int client)
{
	if (!g_bApi)
	{
		Titan_PrintToChat(client, "Contracts are unavailable right now.");
		return false;
	}
	return true;
}

/**
 * The hub. The market count comes from the offers memory (#41), refreshed
 * in the background; only the very first open after a start waits for it.
 */
void ConTracker_Open(int client)
{
	float started = GetEngineTime();
	Search_Reset(client);
	if (!ConTracker_Ready(client))
	{
		return;
	}
	Offers_Open(client, CONTRACT_VIEW_MAIN, "Loading contracts", started);
}

/** A side contract: a solo daily extra, shown without a guild or author label. */
bool ConTracker_IsSide(int client, int n)
{
	return StrEqual(g_Contract[client][n].category, "side");
}

static void ConTracker_TimeLeft(int client, int n, bool &overdue, char[] out, int maxlen)
{
	int left = Format_SecondsLeft(client, n);
	overdue = left <= 0;
	Objective_TimeToString(overdue ? -left : left, out, maxlen);
}

/** "Overdue 2h" or "2h left", or the turn in state. */
static void ConTracker_State(int client, int n, char[] out, int maxlen)
{
	if (g_Contract[client][n].status == CONTRACT_STATUS_COMPLETE)
	{
		strcopy(out, maxlen, Contracts_BonusOpen(client, n) > 0 ? "Ready to turn in, bonus still open" : "Ready to turn in");
		return;
	}
	if (g_Contract[client][n].status == CONTRACT_STATUS_TURNING_IN)
	{
		strcopy(out, maxlen, "Turning in...");
		return;
	}
	char left[32];
	bool overdue;
	ConTracker_TimeLeft(client, n, overdue, left, sizeof(left));
	Format(out, maxlen, overdue ? "Overdue %s" : "%s left", left);
}

/** quiet: a background redraw of the open menu (no sound). market: open contracts on the market. */
void ConTracker_Main(int client, int market, bool quiet = false)
{
	Menu menu = new Menu(ConTracker_MainHandler, CONTRACT_MENU_ACTIONS);
	if (!quiet)
	{
		EmitSoundToClient(client, SND_CYOA_OPEN);
	}
	char line[192], state[96], kind[32], info[40];
	int order[CONTRACT_HELD_MAX];
	int held = Places_Order(client, order);
	Actions_AddTurnInAll(client, menu);
	for (int i = 0; i < held; i++)
	{
		int n = order[i];
		if (Cache_StuckHere(client, n))
		{
			kind[0] = '\0';
			strcopy(state, sizeof(state), "Can't progress on this map");
		}
		else
		{
			Progress_Label(client, n, kind, sizeof(kind));
			StrCat(kind, sizeof(kind), ": ");
			ConTracker_State(client, n, state, sizeof(state));
		}
		Format(line, sizeof(line), FIT_NAME ... "\n   " ... FIT_FILLER ... "%s", g_Contract[client][n].name, kind, state);
		Format(info, sizeof(info), "%s%s", CONTRACT_RUN_ITEM, g_Contract[client][n].runId);
		menu.AddItem(info, line);
	}
	// Shared header (include/titan/menu.inc, #906); how many places are taken is its subtitle.
	line[0] = '\0';
	if (held > 0)
	{
		Format(line, sizeof(line), "%d of %d contract places taken", Places_Taken(client), Places_Count(client));
	}
	TitanMenu_SetTitle(menu, "Contracts", line);
	if (CommandExists("sm_quest"))
	{
		menu.AddItem("daily", "Daily contracts");
	}
	if (CommandExists("sm_challenges"))
	{
		menu.AddItem("campaign", "Campaign contracts");
	}
	menu.AddItem("guild", "Guild contracts");
	if (market > 0)
	{
		Format(line, sizeof(line), "Contract market (%d open)", market);
	}
	else
	{
		strcopy(line, sizeof(line), "Contract market (none open)");
	}
	menu.AddItem("market", line);
	menu.ExitBackButton = CommandExists("sm_today"); // Back: the !today hub, like !help
	Titan_FitMenu(menu, "contracts menu");
	if (menu.DisplayAt(client, Contracts_FirstRow(client, CONTRACT_VIEW_MAIN, menu), MENU_TIME_FOREVER))
	{
		Offers_Shown(client, menu, CONTRACT_VIEW_MAIN);
	}
}

public int ConTracker_MainHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_DisplayItem)
	{
		Contracts_PageRow(client, CONTRACT_VIEW_MAIN, param);
	}
	else if (action == MenuAction_Select)
	{
		g_iFirst[client][CONTRACT_VIEW_MAIN] = menu.Selection;
		char item[40];
		menu.GetItem(param, item, sizeof(item));
		if (strncmp(item, CONTRACT_RUN_ITEM, strlen(CONTRACT_RUN_ITEM)) == 0)
		{
			ConTracker_Active(client, item[strlen(CONTRACT_RUN_ITEM)]);
		}
		else if (StrEqual(item, "turnin"))
		{
			Actions_TurnInAll(client);
		}
		else
		{
			ConTracker_OpenPage(client, item);
		}
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		FakeClientCommand(client, "sm_today");
	}
	else if (action == MenuAction_End)
	{
		Offers_Closed(menu);
		delete menu;
	}
	return 0;
}

/** Guild contracts: what they are, and the website where officers pick them. */
void ConTracker_Guild(int client)
{
	Menu menu = new Menu(ConTracker_GuildHandler);
	TitanMenu_SetTitle(menu, "Contracts -> Guild contracts", "Picked weekly by guild officers.\nYour runs fill the guild bar.\nYou can take each 3 times a week.");
	EmitSoundToClient(client, SND_CYOA_OPEN);
	menu.AddItem("web", "Open on titan.tf");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int ConTracker_GuildHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		Titan_ShowSite(client, "Guild contracts", CONTRACTS_GUILD_URL);
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		ConTracker_Open(client);
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/**
 * Wraps `text` at the menu width and adds it to `out` after `indent` on each
 * line, so no line runs off the screen (#1269).
 */
void Contracts_AddWrapped(char[] out, int maxlen, const char[] indent, const char[] text)
{
	if (text[0] == '\0')
	{
		return;
	}
	char wrapped[384];
	Titan_WrapText(text, wrapped, sizeof(wrapped), TITAN_MENU_WIDTH);
	char lines[12][100];
	int count = ExplodeString(wrapped, "\n", lines, sizeof(lines), sizeof(lines[]));
	for (int i = 0; i < count; i++)
	{
		Format(out, maxlen, "%s\n%s%s", out, indent, lines[i]);
	}
}

/** Legacy ConTracker_ViewActiveContract, for the held contract of `runId`: details, objectives, rewards, turn in / cancel. */
void ConTracker_Active(int client, const char[] runId)
{
	Menu menu = new Menu(ConTracker_ActiveHandler);
	EmitSoundToClient(client, SND_CYOA_OPEN);
	int n = Places_Find(client, runId);
	if (n == -1)
	{
		TitanMenu_SetTitle(menu, "Contracts -> Your contract");
		menu.AddItem("", "You do not have this contract any more", ITEMDRAW_DISABLED);
		menu.ExitBackButton = true;
		menu.Display(client, MENU_TIME_FOREVER);
		return;
	}
	char text[256], details[1536], expected[96], state[48], number[16], goal[16];
	bool overdue = Format_SecondsLeft(client, n) <= 0;
	Format_Expected(client, n, overdue, true, expected, sizeof(expected));
	ConTracker_State(client, n, state, sizeof(state));
	strcopy(details, sizeof(details), state);
	if (Cache_StuckHere(client, n))
	{
		StrCat(details, sizeof(details), "\nCan't progress on this map"); // the panel leaves it out (#1419, #1501)
	}
	Contracts_AddWrapped(details, sizeof(details), "", expected);
	StrCat(details, sizeof(details), "\n \nObjectives");
	for (int i = 0; i < g_Contract[client][n].taskCount; i++)
	{
		Objective_Number(g_Tasks[client][TASK(n, i)].goal, goal, sizeof(goal));
		if (g_Contract[client][n].scoreMode)
		{
			Format(text, sizeof(text), "- " ... FIT_NAME ... " +%s CP", g_Tasks[client][TASK(n, i)].name, goal);
		}
		else
		{
			Objective_Number(Contracts_TaskCurrent(client, n, i), number, sizeof(number));
			Format(text, sizeof(text), "- " ... FIT_NAME ... " %s/%s", g_Tasks[client][TASK(n, i)].name, number, goal);
		}
		Contracts_AddWrapped(details, sizeof(details), "  ", text);
	}
	StrCat(details, sizeof(details), "\n \nRewards");
	char path[64], field[32], label[128];
	Cache_Path(client, n, "rewards", path, sizeof(path));
	int rewards = TitanAPI_GetArrayLength(client, path);
	for (int i = 0; i < rewards; i++)
	{
		Format(field, sizeof(field), "rewards.%d.label", i);
		Cache_Path(client, n, field, path, sizeof(path));
		if (TitanAPI_GetString(client, path, label, sizeof(label)))
		{
			TitanAPI_SanitizeRemoteText(label, sizeof(label));
			Format(text, sizeof(text), "- " ... FIT_NAME, label);
			Contracts_AddWrapped(details, sizeof(details), "  ", text);
		}
	}
	if (rewards <= 0)
	{
		StrCat(details, sizeof(details), "\n  No rewards");
	}
	// Title: the name, what it asks and who gave it; side contracts are solo
	// daily extras and show no guild or author (#62).
	char title[1024], stars[32];
	Objective_Stars(g_Contract[client][n].level, stars, sizeof(stars));
	strcopy(title, sizeof(title), "Contracts -> Your contract");
	Format(text, sizeof(text), FIT_NAME ... " %s", g_Contract[client][n].name, stars);
	Contracts_AddWrapped(title, sizeof(title), "", text);
	// The page is one TF2 menu: Titan_FitMenu shortens the names and this text first.
	if (g_Contract[client][n].description[0] != '\0')
	{
		Format(text, sizeof(text), FIT_DETAIL, g_Contract[client][n].description);
		Contracts_AddWrapped(title, sizeof(title), "", text);
	}
	if (ConTracker_IsSide(client, n))
	{
		StrCat(title, sizeof(title), "\nSide contract");
	}
	else
	{
		Format(text, sizeof(text), "From " ... FIT_NAME, g_Contract[client][n].author);
		Contracts_AddWrapped(title, sizeof(title), "", text);
	}
	Titan_MenuTitle(menu, "%s", title);
	menu.AddItem(runId, details); // the handler reads the run from this item

	if (g_Contract[client][n].status == CONTRACT_STATUS_COMPLETE)
	{
		int open = Contracts_BonusOpen(client, n);
		strcopy(text, sizeof(text), ">>> Turn in contract");
		if (open > 0)
		{
			Format(text, sizeof(text), ">>> Turn in without the open bonus (%d Credits)", open);
		}
		menu.AddItem("TurnIn", text);
	}
	else if (g_Contract[client][n].status == CONTRACT_STATUS_ACTIVE)
	{
		menu.AddItem("Cancel", "Cancel contract");
	}
	// Track / Untrack: an untracked contract still counts, it is only hidden
	// from the side panel (#748).
	menu.AddItem("Track", TitanTracking_Is(client, "contract", g_Contract[client][n].runId)
		? "Untrack (hide from side panel)" : "Track (show on side panel)");
	menu.ExitBackButton = true;
	Titan_FitMenu(menu, "contract page");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int ConTracker_ActiveHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char item[32], runId[32];
		menu.GetItem(param, item, sizeof(item));
		menu.GetItem(0, runId, sizeof(runId));
		if (StrEqual(item, "TurnIn"))
		{
			Actions_TurnIn(client, runId);
		}
		else if (StrEqual(item, "Cancel"))
		{
			Actions_CancelMenu(client, runId);
		}
		else if (StrEqual(item, "Track"))
		{
			ConTracker_ToggleTrack(client, runId);
		}
		else
		{
			ConTracker_Active(client, runId);
		}
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		if (!Search_Back(client))
		{
			ConTracker_Open(client);
		}
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/** Track or untrack the contract of `runId` (`tracking.set`), shown at once, then the view again. */
static void ConTracker_ToggleTrack(int client, const char[] runId)
{
	int n = Places_Find(client, runId);
	if (n == -1)
	{
		ConTracker_Active(client, runId); // says that it is gone
		return;
	}
	bool tracked = !TitanTracking_Is(client, "contract", runId);
	if (!g_bApi || !TitanTracking_Set(client, "contract", runId, tracked))
	{
		Titan_PrintToChat(client, "Service temporarily unavailable. Please try again later.");
	}
	else
	{
		TitanTracking_PatchLocal(client, "contract", runId, tracked);
		TitanTracking_Hint(client, tracked, Panel_FitsMap(client, n));
		Panel_Refresh(client);
	}
	ConTracker_Active(client, runId);
}

/** A refused Track / Untrack: the server's list comes back, with the reason. */
void ConTracker_OnTrackResult(const char[] steamId64, TitanEventStatus status, const char[] code)
{
	if (status != TitanEvent_Rejected && status != TitanEvent_Expired)
	{
		return;
	}
	int client = TitanAPI_FindClientBySteamId64(steamId64);
	if (client > 0)
	{
		TitanAPI_RefreshPlayer(client, "tracking");
		TitanTracking_Refused(client, code);
	}
}
