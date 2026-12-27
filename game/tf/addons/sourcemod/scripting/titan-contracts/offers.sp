// titan-contracts: one offered contract's page and its confirm menu
// (legacy titan/contract/contracker_limited.sp, the confirm menu of accept.sp).
// GET /contracts/offers/:contractId (objectives and rewards) is the same for
// every player, so the answers are kept here in memory, asked ahead when the
// list opens (offers_list.sp), and the menu draws from them at once; one older
// than CONTRACT_OFFERS_FRESH asks again in the background and redraws the open
// menu if the answer changed (#41).

/* ------------------------------- detail memory ------------------------------ */

#define OFFERS_DETAILS_MAX 64

/** One /contracts/offers/:contractId answer (s_Details, by contractId). */
enum struct OfferDetail
{
	JSONObject json;  // own copy; null = not on the market (or not answered yet)
	int hash;
	float at;         // answered at (GetEngineTime), 0.0 = nothing to show yet
	float asked;      // in flight since, 0.0 = none
}

static StringMap s_Details;

/** Also hashes the offer rows (offers_list.sp). */
int Offers_Hash(int hash, const char[] text)
{
	for (int i = 0; text[i] != '\0'; i++)
	{
		hash = hash * 31 + text[i];
	}
	return hash;
}

static void Offers_ClearDetails()
{
	if (s_Details == null)
	{
		return;
	}
	StringMapSnapshot keys = s_Details.Snapshot();
	char contractId[32];
	OfferDetail entry;
	for (int i = 0; i < keys.Length; i++)
	{
		keys.GetKey(i, contractId, sizeof(contractId));
		if (s_Details.GetArray(contractId, entry, sizeof(entry)))
		{
			delete entry.json;
		}
	}
	delete keys;
	s_Details.Clear();
}

/** OnPluginEnd (Offers_Free): free the details. */
void Offers_FreeDetails()
{
	Offers_ClearDetails();
	delete s_Details;
}

/* ---------------------------------- detail ---------------------------------- */

/** From memory when this contract was answered before (prefetched by the list), else wait as before. */
void Offers_Detail(int client)
{
	float started = GetEngineTime();
	OfferDetail entry;
	if (s_Details != null && s_Details.GetArray(g_sDetailContract[client], entry, sizeof(entry)) && entry.at > 0.0)
	{
		g_iWaiting[client] = CONTRACT_VIEW_NONE;
		Titan_ResetLoading(client);
		Offers_DrawDetail(client, entry.json, false);
		TitanPerf_Log("contract-detail", "cache", started);
		Offers_FetchDetail(g_sDetailContract[client]);
		return;
	}
	if (!g_bApi)
	{
		Offers_DrawDetail(client, null, false);
		return;
	}
	g_iWaiting[client] = CONTRACT_VIEW_DETAIL;
	g_fWaitingAt[client] = started;
	Titan_ShowLoading(client, "Loading Contract");
	Titan_LoadingRetry(client, Offers_RetryDetail);
	Offers_FetchDetail(g_sDetailContract[client]);
}

static void Offers_RetryDetail(int client, any data)
{
	Offers_Detail(client);
}

/** Ask one contract's detail in the background unless it is fresh or already asked. live: skip every cache. */
void Offers_FetchDetail(const char[] contractId, bool live = false)
{
	if (!g_bApi || contractId[0] == '\0')
	{
		return;
	}
	if (s_Details == null)
	{
		s_Details = new StringMap();
	}
	OfferDetail entry;
	float now = GetEngineTime();
	if (s_Details.GetArray(contractId, entry, sizeof(entry)))
	{
		if ((entry.asked > 0.0 && now - entry.asked < CONTRACT_REQUEST_TIMEOUT)
			|| (!live && entry.at > 0.0 && now - entry.at < float(CONTRACT_OFFERS_FRESH)))
		{
			return;
		}
	}
	else
	{
		if (s_Details.Size >= OFFERS_DETAILS_MAX)
		{
			Offers_ClearDetails(); // contracts come and go: start over rather than grow
		}
		entry.json = null;
		entry.hash = 0;
		entry.at = 0.0;
	}
	entry.asked = now;
	s_Details.SetArray(contractId, entry, sizeof(entry));
	DataPack pack = new DataPack();
	pack.WriteString(contractId);
	char path[64];
	Format(path, sizeof(path), "/contracts/offers/%s", contractId);
	TitanAPI_Get(path, null, Offers_OnDetail, pack, CONTRACT_OFFERS_CACHE, 0, live ? 0 : CONTRACT_OFFERS_FRESH);
}

public void Offers_OnDetail(int httpStatus, JSON body, const char[] error, any data)
{
	DataPack pack = view_as<DataPack>(data);
	pack.Reset();
	char contractId[32];
	pack.ReadString(contractId, sizeof(contractId));
	delete pack;
	if (s_Details == null)
	{
		s_Details = new StringMap();
	}
	OfferDetail entry;
	if (!s_Details.GetArray(contractId, entry, sizeof(entry)))
	{
		entry.json = null;
		entry.hash = 0;
		entry.at = 0.0;
		entry.asked = 0.0;
	}
	if (entry.asked > 0.0)
	{
		TitanPerf_Log("contract-detail", "bg", entry.asked);
	}
	entry.asked = 0.0;
	// What the players see: this answer, or null = "not available right now" (as before).
	JSONObject detail = null;
	bool changed = false;
	bool failed = false;
	if (httpStatus == 200 && body != null)
	{
		detail = view_as<JSONObject>(body);
		// Own copy (the body is titan-api's), hashed to tell a changed answer.
		static char s_Json[16384];
		JSONObject copy = null;
		int hash = 0;
		if (body.ToString(s_Json, sizeof(s_Json), JSON_COMPACT | JSON_SORT_KEYS))
		{
			hash = Offers_Hash(0, s_Json);
			copy = JSONObject.FromString(s_Json);
		}
		changed = entry.json == null || hash != entry.hash;
		delete entry.json;
		entry.json = copy;
		entry.hash = hash;
		entry.at = copy != null ? GetEngineTime() : 0.0;
	}
	else if (httpStatus >= 400 && httpStatus < 500)
	{
		// Gone from the market: remembered, so the menu says so at once.
		changed = entry.json != null;
		delete entry.json;
		entry.hash = 0;
		entry.at = GetEngineTime();
	}
	else
	{
		detail = entry.json; // offline: the last answer, if any
		failed = true;
	}
	s_Details.SetArray(contractId, entry, sizeof(entry));
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!StrEqual(g_sDetailContract[client], contractId))
		{
			continue;
		}
		if (g_iWaiting[client] == CONTRACT_VIEW_DETAIL)
		{
			g_iWaiting[client] = CONTRACT_VIEW_NONE;
			if (!Titan_HideLoading(client))
			{
				continue;
			}
			TitanPerf_Log("contract-detail", "api", g_fWaitingAt[client]);
			if (failed && detail == null)
			{
				Titan_LoadingFailed(client, "The contract did not load.");
				continue;
			}
			Offers_DrawDetail(client, detail, false);
		}
		else if (changed && g_hShown[client] != null && g_iShown[client] == CONTRACT_VIEW_DETAIL)
		{
			Offers_DrawDetail(client, detail, true);
		}
	}
}

/** Objectives ("tasks") or rewards as "- ..." lines wrapped to the menu width (#1269), "" when none. */
static void Offers_Block(JSONObject detail, const char[] key, bool score, char[] out, int maxlen)
{
	out[0] = '\0';
	JSONArray list = detail.HasKey(key) ? view_as<JSONArray>(detail.Get(key)) : null;
	char text[128], number[16], line[160];
	for (int i = 0; list != null && i < list.Length; i++)
	{
		JSONObject row = view_as<JSONObject>(list.Get(i));
		if (row == null)
		{
			continue;
		}
		if (StrEqual(key, "tasks"))
		{
			row.GetString("name", text, sizeof(text));
			TitanAPI_SanitizeRemoteText(text, sizeof(text));
			Objective_Number(row.GetInt("goal"), number, sizeof(number));
			Format(line, sizeof(line), score ? "- " ... FIT_NAME ... " +%s CP" : "- " ... FIT_NAME ... " (%s)", text, number);
		}
		else
		{
			row.GetString("label", text, sizeof(text));
			TitanAPI_SanitizeRemoteText(text, sizeof(text));
			Format(line, sizeof(line), "- " ... FIT_NAME, text);
		}
		delete row;
		Contracts_AddWrapped(out, maxlen, "  ", line);
	}
	delete list;
}

/** detail: the answer (memory or a callback body); null = not available. quiet: background redraw. */
static void Offers_DrawDetail(int client, JSONObject detail, bool quiet)
{
	Menu menu = new Menu(Offers_DetailHandler);
	if (!quiet)
	{
		EmitSoundToClient(client, SND_QUEST_ALERT);
	}
	if (detail == null)
	{
		TitanMenu_SetTitle(menu, "Contracts -> Contract");
		menu.AddItem("", "No longer on offer.");
		menu.ExitBackButton = true;
		if (menu.Display(client, MENU_TIME_FOREVER))
		{
			Offers_Shown(client, menu, CONTRACT_VIEW_DETAIL);
		}
		return;
	}
	char name[96], description[192], author[64], stars[32], expires[32], offerId[32];
	detail.GetString("name", name, sizeof(name));
	detail.GetString("description", description, sizeof(description));
	detail.GetString("author", author, sizeof(author));
	detail.GetString("offerId", offerId, sizeof(offerId));
	TitanAPI_SanitizeRemoteText(name, sizeof(name));
	TitanAPI_SanitizeRemoteText(description, sizeof(description));
	TitanAPI_SanitizeRemoteText(author, sizeof(author));
	Objective_Stars(detail.GetInt("level"), stars, sizeof(stars));
	Objective_TimeToString(detail.GetInt("expiresAt") - Contracts_Now(), expires, sizeof(expires));
	char category[16];
	category[0] = '\0';
	if (detail.HasKey("category"))
	{
		detail.GetString("category", category, sizeof(category));
	}
	bool side = StrEqual(category, "side");

	char kind[16], block[768], objectives[800], rewards[800], line[256];
	detail.GetString("kind", kind, sizeof(kind));
	bool score = StrEqual(kind, "score");
	Offers_Block(detail, "tasks", score, block, sizeof(block));
	if (score)
	{
		char goal[16];
		Objective_Number(detail.GetInt("goal"), goal, sizeof(goal));
		Format(objectives, sizeof(objectives), "Objectives (0/%s CP)%s", goal, block);
	}
	else
	{
		Format(objectives, sizeof(objectives), "Objectives%s", block);
	}
	Offers_Block(detail, "rewards", false, block, sizeof(block));
	Format(rewards, sizeof(rewards), "Rewards%s", block[0] == '\0' ? "\n  No rewards" : block);

	// Class contracts: the rank and what it takes (staff tune it on the site).
	char rank[24], stamp[8], requirement[96], rankBlock[384];
	rankBlock[0] = '\0';
	if (Format_Rank(detail, rank, sizeof(rank), stamp, sizeof(stamp)))
	{
		Format(rankBlock, sizeof(rankBlock), "\nRank %s", rank);
		if (detail.HasKey("rankRequirement") && !detail.IsNull("rankRequirement"))
		{
			detail.GetString("rankRequirement", requirement, sizeof(requirement));
			TitanAPI_SanitizeRemoteText(requirement, sizeof(requirement));
			Contracts_AddWrapped(rankBlock, sizeof(rankBlock), "", requirement);
		}
	}
	char title[1024];
	strcopy(title, sizeof(title), side ? "Daily contracts -> Side contract" : "Contracts -> Contract market");
	Format(line, sizeof(line), FIT_NAME, name);
	Contracts_AddWrapped(title, sizeof(title), "", line);
	// The page is one TF2 menu: Titan_FitMenu shortens the names and this text first.
	if (description[0] != '\0')
	{
		Format(line, sizeof(line), FIT_DETAIL, description);
		Contracts_AddWrapped(title, sizeof(title), "", line);
	}
	if (!side)
	{
		Format(line, sizeof(line), "From " ... FIT_NAME, author);
		Contracts_AddWrapped(title, sizeof(title), "", line);
	}
	StrCat(title, sizeof(title), rankBlock);
	Format(line, sizeof(line), "\nDifficulty %s\nExpires in %s", stars, expires);
	StrCat(title, sizeof(title), line);
	char currency[8], fee[40];
	int amount = Format_ReadFee(detail, currency, sizeof(currency));
	if (amount > 0)
	{
		Format_Fee(amount, currency, fee, sizeof(fee));
		Format(line, sizeof(line), "\nEntry fee %s", fee);
		StrCat(title, sizeof(title), line);
	}
	char full[192];
	bool holds = Places_Holds(client, g_sDetailContract[client]);
	bool busy = Places_Full(client, full, sizeof(full)) || holds;
	if (holds)
	{
		strcopy(full, sizeof(full), "You already have this contract.");
	}
	if (busy)
	{
		Contracts_AddWrapped(title, sizeof(title), "", full);
	}
	else
	{
		// The rule of this contract: when it is due if you take it now.
		char end[32], zone[16];
		int zoneOffset = Titan_PlayerZone(client, zone, sizeof(zone));
		Titan_FormatZoneWeekdayTime(GetTime() + detail.GetInt("timeLimit"), zoneOffset, end, sizeof(end));
		Format(line, sizeof(line), "\nTake now: due %s %s", end, zone);
		StrCat(title, sizeof(title), line);
	}
	Titan_MenuTitle(menu, "%s", title);
	menu.AddItem("", objectives, ITEMDRAW_DISABLED);
	menu.AddItem("", rewards, ITEMDRAW_DISABLED);
	char info[72];
	Format(info, sizeof(info), "%s|%s|%d|%s", g_sDetailContract[client], offerId, amount, currency);
	menu.AddItem(info, busy ? (holds ? "Take it (you have it)" : "Take it (no free place)") : "Take this contract", busy ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	menu.ExitBackButton = true;
	Titan_FitMenu(menu, "contract offer");
	if (menu.Display(client, MENU_TIME_FOREVER))
	{
		Offers_Shown(client, menu, CONTRACT_VIEW_DETAIL);
	}
}

public int Offers_DetailHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char info[72];
		menu.GetItem(param, info, sizeof(info));
		if (info[0] != '\0')
		{
			Offers_Confirm(client, info);
		}
		else
		{
			Offers_List(client);
		}
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		Offers_List(client);
	}
	else if (action == MenuAction_End)
	{
		Offers_Closed(menu);
		delete menu;
	}
	return 0;
}

/** Legacy ConTracker_ViewLimitedTimedContracts_DetailActions. */
void Offers_Confirm(int client, const char[] info)
{
	Menu menu = new Menu(Offers_ConfirmHandler);
	EmitSoundToClient(client, SND_CYOA_OPEN);
	char parts[4][32], fee[128];
	ExplodeString(info, "|", parts, sizeof(parts), sizeof(parts[]));
	bool enough = Format_FeeNotice(client, StringToInt(parts[2]), parts[3], fee, sizeof(fee));
	if (g_bSideList[client])
	{
		// Side contracts have no late or cancel fee.
		TitanMenu_SetTitle(menu, "Take this contract?", fee);
	}
	else
	{
		char about[288], charge[24];
		Titan_FormatCredits(RoundFloat(CONTRACT_OVERDUE_CHARGE * 100.0), charge, sizeof(charge));
		Format(about, sizeof(about), "%sNot finished 2 days after\nit is due: %s+ fee.\nCancelling costs a fee.", fee, charge);
		TitanMenu_SetTitle(menu, "Take this contract?", about);
	}
	menu.AddItem(info, "Yes, take it", enough ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	menu.AddItem("Cancel", "No, go back");
	menu.ExitBackButton = false;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Offers_ConfirmHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char info[72];
		menu.GetItem(param, info, sizeof(info));
		if (param == 0)
		{
			char parts[4][32];
			ExplodeString(info, "|", parts, sizeof(parts), sizeof(parts[]));
			Actions_Accept(client, parts[0], parts[1], StringToInt(parts[2]), parts[3]);
		}
		else
		{
			Offers_Detail(client);
		}
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/* --------------------------------- tutorial -------------------------------- */

void Offers_Tutorial(int client)
{
	EmitSoundToClient(client, SND_CYOA_OPEN);
	Panel panel = new Panel();
	Titan_PanelTitle(panel, "Contract market -> How it works");
	panel.DrawItem("First come, first served\nA taken contract is gone.");
	panel.DrawItem("Be on time\nNot finished 2 days after\nit is due: you pay a fee.\nCancelling costs a fee.");
	panel.DrawItem("Back to the market");
	panel.DrawItem(" ", ITEMDRAW_SPACER);
	for (int i = 0; i < 5; i++)
	{
		panel.DrawItem(" ", ITEMDRAW_NOTEXT);
	}
	panel.DrawItem("Close", ITEMDRAW_CONTROL);
	panel.Send(client, Offers_TutorialHandler, MENU_TIME_FOREVER);
	delete panel;
}

public int Offers_TutorialHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		if (param == 3)
		{
			Offers_Authors(client);
		}
		else if (param != 10)
		{
			Offers_Tutorial(client);
		}
	}
	return 0;
}
