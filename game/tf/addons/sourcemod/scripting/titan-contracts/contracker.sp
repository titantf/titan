// titan-contracts: the one Contracts menu (#1269, names from #62) and the
// active contract view (legacy titan/contract/command.sp,
// contracker_overview.sp, contracker_active.sp). Pages:
// - Daily contracts: titan-quests (!quest), with the side contracts (solo,
//   daily-capped extras) listed from there (sm_contracts side);
// - Campaign contracts: titan-challenges (!challenges);
// - Guild contracts: picked by guild officers on the website;
// - Contract market: the shared offers (offers_list.sp), side ones left out.
// Every old command opens its page: the job and market commands the market,
// !contracts the hub; `sm_contracts <daily|campaign|guild|market|side>` opens
// one page (the other plugins' Back and links use it).

#include <titan/menu>
#include <titan/common/wrap>
#include <titan/site>

#define CONTRACTS_GUILD_URL "https://titan.tf/guilds"

void ConTracker_Init()
{
	static const char commands[][] = { "sm_j", "sm_jm", "sm_job", "sm_jobm", "sm_jobmarket", "sm_jobsmarket", "sm_cont", "sm_contract", "sm_contracts", "sm_contracker" };
	for (int i = 0; i < sizeof(commands); i++)
	{
		RegConsoleCmd(commands[i], Command_ConTracker, "Open the contracts menu.");
	}
	// Roleplay maps use sm_jobs for their own job system (legacy g_bIsNotRP).
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	if (StrContains(map, "rp_") == -1)
	{
		RegConsoleCmd("sm_jobs", Command_ConTracker, "Open the contracts menu.");
	}
}

public Action Command_ConTracker(int client, int args)
{
	if (!Contracts_IsHuman(client))
	{
		return Plugin_Handled;
	}
	char page[16];
	page[0] = '\0';
	if (args >= 1)
	{
		GetCmdArg(1, page, sizeof(page));
	}
	else
	{
		// The old job board commands (!job, !jobs, !jm, ...) open the market.
		char name[32];
		GetCmdArg(0, name, sizeof(name));
		if (StrContains(name, "sm_j", false) == 0)
		{
			strcopy(page, sizeof(page), "market");
		}
	}
	ConTracker_OpenPage(client, page);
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

static bool ConTracker_Ready(int client)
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
	if (!ConTracker_Ready(client))
	{
		return;
	}
	Offers_Open(client, CONTRACT_VIEW_MAIN, "Loading contracts", started);
}

public Action ConTracker_Timer_Open(Handle timer, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client > 0)
	{
		ConTracker_Open(client);
	}
	return Plugin_Stop;
}

/** A side contract: a solo daily extra, shown without a guild or author label. */
bool ConTracker_IsSide(int client)
{
	return StrEqual(g_Contract[client].category, "side");
}

static void ConTracker_TimeLeft(int client, bool &overdue, char[] out, int maxlen)
{
	int left = Format_SecondsLeft(client);
	overdue = left <= 0;
	Objective_TimeToString(overdue ? -left : left, out, maxlen);
}

/** "Overdue 2h" or "2h left", or the turn in state. */
static void ConTracker_State(int client, char[] out, int maxlen)
{
	if (g_Contract[client].status == CONTRACT_STATUS_COMPLETE)
	{
		strcopy(out, maxlen, "Ready to turn in");
		return;
	}
	if (g_Contract[client].status == CONTRACT_STATUS_TURNING_IN)
	{
		strcopy(out, maxlen, "Turning in...");
		return;
	}
	char left[32];
	bool overdue;
	ConTracker_TimeLeft(client, overdue, left, sizeof(left));
	Format(out, maxlen, overdue ? "Overdue %s" : "%s left", left);
}

/** quiet: a background redraw of the open menu (no sound). market: open contracts on the market. */
void ConTracker_Main(int client, int market, bool quiet = false)
{
	Menu menu = new Menu(ConTracker_MainHandler);
	TitanMenu_SetTitle(menu, "Contracts"); // shared header (include/titan/menu.inc, #906)
	if (!quiet)
	{
		EmitSoundToClient(client, SND_CYOA_OPEN);
	}
	char line[128], fit[96], state[48];
	if (g_Contract[client].active)
	{
		Format(line, sizeof(line), "%s: %s", ConTracker_IsSide(client) ? "Side contract" : "Your contract", g_Contract[client].name);
		TitanMenu_Fit(fit, sizeof(fit), line);
		ConTracker_State(client, state, sizeof(state));
		Format(line, sizeof(line), Cache_StuckHere(client) ? "%s\n  %s\n  Can't progress on this map" : "%s\n  %s", fit, state);
		menu.AddItem("current", line);
	}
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
	if (menu.Display(client, MENU_TIME_FOREVER))
	{
		Offers_Shown(client, menu, CONTRACT_VIEW_MAIN);
	}
}

public int ConTracker_MainHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char item[16];
		menu.GetItem(param, item, sizeof(item));
		if (StrEqual(item, "current"))
		{
			ConTracker_Active(client);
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
	TitanMenu_SetTitle(menu, "Contracts -> Guild contracts", "Picked weekly by guild officers.\nYour runs fill the guild bar.");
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

/** Legacy ConTracker_ViewActiveContract: details, objectives, rewards, turn in / cancel. */
void ConTracker_Active(int client)
{
	Menu menu = new Menu(ConTracker_ActiveHandler);
	EmitSoundToClient(client, SND_CYOA_OPEN);
	if (!g_Contract[client].active)
	{
		TitanMenu_SetTitle(menu, "Contracts -> Your contract");
		menu.AddItem("", "No contract taken", ITEMDRAW_DISABLED);
		menu.ExitBackButton = true;
		menu.Display(client, MENU_TIME_FOREVER);
		return;
	}
	char text[256], details[1536], expected[96], state[48], number[16], goal[16];
	bool overdue = Format_SecondsLeft(client) <= 0;
	Format_Expected(client, overdue, true, expected, sizeof(expected));
	ConTracker_State(client, state, sizeof(state));
	strcopy(details, sizeof(details), state);
	if (Cache_StuckHere(client))
	{
		StrCat(details, sizeof(details), "\nCan't progress on this map"); // the panel leaves it out (#1419, #1501)
	}
	Contracts_AddWrapped(details, sizeof(details), "", expected);
	StrCat(details, sizeof(details), "\n \nObjectives");
	for (int i = 0; i < g_Contract[client].taskCount; i++)
	{
		Objective_Number(g_Tasks[client][i].goal, goal, sizeof(goal));
		if (g_Contract[client].scoreMode)
		{
			Format(text, sizeof(text), "- %s +%s CP", g_Tasks[client][i].name, goal);
		}
		else
		{
			Objective_Number(Contracts_TaskCurrent(client, i), number, sizeof(number));
			Format(text, sizeof(text), "- %s %s/%s", g_Tasks[client][i].name, number, goal);
		}
		Contracts_AddWrapped(details, sizeof(details), "  ", text);
	}
	StrCat(details, sizeof(details), "\n \nRewards");
	int rewards = TitanAPI_GetArrayLength(client, "contracts.active.rewards");
	char path[64], label[128];
	for (int i = 0; i < rewards; i++)
	{
		Format(path, sizeof(path), "contracts.active.rewards.%d.label", i);
		if (TitanAPI_GetString(client, path, label, sizeof(label)))
		{
			TitanAPI_SanitizeRemoteText(label, sizeof(label));
			Format(text, sizeof(text), "- %s", label);
			Contracts_AddWrapped(details, sizeof(details), "  ", text);
		}
	}
	if (rewards <= 0)
	{
		StrCat(details, sizeof(details), "\n  No rewards");
	}
	StrCat(details, sizeof(details), "\n \n");
	// Title: the name, what it asks and who gave it; side contracts are solo
	// daily extras and show no guild or author (#62).
	char title[1024], stars[32];
	Objective_Stars(g_Contract[client].level, stars, sizeof(stars));
	strcopy(title, sizeof(title), "Contracts -> Your contract");
	Format(text, sizeof(text), "%s %s", g_Contract[client].name, stars);
	Contracts_AddWrapped(title, sizeof(title), "", text);
	// The page is one TF2 menu (CONTRACT_PAGE_BYTES): a long objective list
	// matters more than the flavour text.
	if (strlen(title) + strlen(g_Contract[client].description) + strlen(details) < CONTRACT_PAGE_BYTES)
	{
		Contracts_AddWrapped(title, sizeof(title), "", g_Contract[client].description);
	}
	if (ConTracker_IsSide(client))
	{
		StrCat(title, sizeof(title), "\nSide contract");
	}
	else
	{
		Format(text, sizeof(text), "From %s", g_Contract[client].author);
		Contracts_AddWrapped(title, sizeof(title), "", text);
	}
	StrCat(title, sizeof(title), "\n \n");
	Titan_MenuTitle(menu, "%s", title);
	menu.AddItem("current", details);

	if (g_Contract[client].status == CONTRACT_STATUS_COMPLETE)
	{
		menu.AddItem("TurnIn", ">>> Turn in contract");
	}
	else if (g_Contract[client].status == CONTRACT_STATUS_ACTIVE)
	{
		menu.AddItem("Cancel", "Cancel contract");
	}
	// Track / Untrack: an untracked contract still counts, it is only hidden
	// from the side panel (#748).
	menu.AddItem("Track", TitanTracking_Is(client, "contract", g_Contract[client].runId)
		? "Untrack (hide from side panel)" : "Track (show on side panel)");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int ConTracker_ActiveHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char item[16];
		menu.GetItem(param, item, sizeof(item));
		if (StrEqual(item, "TurnIn"))
		{
			Actions_TurnIn(client);
		}
		else if (StrEqual(item, "Cancel"))
		{
			Actions_CancelMenu(client);
		}
		else if (StrEqual(item, "Track"))
		{
			ConTracker_ToggleTrack(client);
		}
		else
		{
			ConTracker_Active(client);
		}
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

/** Track or untrack the open contract (`tracking.set`), shown at once, then the view again. */
static void ConTracker_ToggleTrack(int client)
{
	if (!g_Contract[client].active || !g_bApi)
	{
		return;
	}
	bool tracked = !TitanTracking_Is(client, "contract", g_Contract[client].runId);
	if (!TitanTracking_Set(client, "contract", g_Contract[client].runId, tracked))
	{
		Titan_PrintToChat(client, "Service temporarily unavailable. Please try again later.");
	}
	else
	{
		TitanTracking_PatchLocal(client, "contract", g_Contract[client].runId, tracked);
		TitanTracking_Hint(client, tracked, Panel_FitsMap(client));
		Panel_Refresh(client);
	}
	ConTracker_Active(client);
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
