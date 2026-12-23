// titan-quests: side panel lines, drawn by titan-hud (optional). Manual mode
// (#1269): the daily contracts on the player's tracked list (#748, the
// `tracking` section the website changes too) in that order, one short line
// each: "★ Kill 10 robots as Heavy 3/10", through TitanHud_SetPanelLine at the
// place of the first one in the list. Auto mode (#1419): the same tracked ones,
// one block each through TitanHud_OfferPanelLine, closest to complete first. In
// both modes one that is not tracked never shows, and one that cannot progress
// on this map stays tracked but off the panel, until a map where it can (#1419).

#define PANEL_OWNER "quests"
#define PANEL_WRAP 34            // bytes per line, as the Team Contract objectives
#define PANEL_HERE_SECONDS 10.0  // the map part of "can progress here" is kept this long

static bool s_bLocal[(MAXPLAYERS + 1) * QUESTS_MAX];
static float s_fLocalAt[MAXPLAYERS + 1];

/** The quests changed: check again where they can progress. */
void Panel_Forget(int client)
{
	s_fLocalAt[client] = 0.0;
}

static void Panel_CheckLocal(int client)
{
	float now = GetEngineTime();
	if (s_fLocalAt[client] > 0.0 && now - s_fLocalAt[client] < PANEL_HERE_SECONDS)
	{
		return;
	}
	s_fLocalAt[client] = now;
	for (int slot = 0; slot < QUESTS_MAX; slot++)
	{
		int index = Quest_Index(client, slot);
		s_bLocal[index] = g_Quest[index].used && g_Quest[index].filterReady
			&& Objective_IsLocal(g_QuestFilter[index], g_sServerType) && Law_CodeFitsMap(g_Quest[index].code);
	}
}

/** Can the quest at `slot` progress in this mode and on this map? */
bool Panel_FitsMap(int client, int slot)
{
	Panel_CheckLocal(client);
	return s_bLocal[Quest_Index(client, slot)];
}

void Panel_Refresh(int client)
{
	if (!g_bHud || !QL_IsHuman(client))
	{
		return;
	}
	if (GetFeatureStatus(FeatureType_Native, "TitanHud_IsPanelAuto") != FeatureStatus_Available
		|| !TitanHud_IsPanelAuto(client))
	{
		Panel_Lines(client);
		return;
	}
	TitanHud_ClearPanel(client, PANEL_OWNER);
	if (g_bLoaded[client])
	{
		Panel_Offer(client);
	}
}

/** Manual mode: the tracked daily contracts, in the player's order. */
static void Panel_Lines(int client)
{
	char text[512];
	text[0] = '\0';
	int top = -1;
	Panel_CheckLocal(client);
	int count = g_bLoaded[client] ? TitanTracking_Count(client) : 0;
	// -1 before the list is known: nothing shows, the old pins are no stand-in (#1419).
	char kind[16], id[40];
	for (int i = 0; i < count; i++)
	{
		if (!TitanTracking_At(client, i, kind, sizeof(kind), id, sizeof(id)) || !StrEqual(kind, "quest"))
		{
			continue;
		}
		for (int slot = 0; slot < QUESTS_MAX; slot++)
		{
			int index = Quest_Index(client, slot);
			if (s_bLocal[index] && StrEqual(g_Quest[index].id, id))
			{
				Panel_Add(index, text, sizeof(text));
				top = top == -1 ? i : top;
			}
		}
	}
	// A changed place leaves the old line behind: clear first.
	TitanHud_ClearPanel(client, PANEL_OWNER);
	if (top >= 0)
	{
		StrCat(text, sizeof(text), " \n");
		TitanHud_SetPanelLine(client, PANEL_OWNER, TITAN_TRACK_ORDER(top), text);
	}
}

/** Append "★ <description> 3/10", cut to one line of the panel. */
static void Panel_Add(int index, char[] text, int maxlen)
{
	char line[128], name[64], progress[16], goal[16], count[40];
	QL_Number(g_Quest[index].progress, progress, sizeof(progress));
	QL_Number(g_Quest[index].goal, goal, sizeof(goal));
	FormatEx(count, sizeof(count), "%s/%s", progress, goal);
	// "★ " and " 3/10" share the line's width with the name.
	int width = TITAN_MENU_WIDTH - 3 - strlen(count);
	TitanMenu_Fit(name, sizeof(name), g_Quest[index].description, width < 12 ? 12 : width);
	FormatEx(line, sizeof(line), "★ %s %s\n", name, count);
	StrCat(text, maxlen, line);
}

/** Auto mode: the tracked daily contracts that can progress here. */
static void Panel_Offer(int client)
{
	Panel_CheckLocal(client);
	int ranks[QUESTS_MAX] = { -1, ... };
	int tracked = TitanTracking_Count(client);
	char kind[16], id[40];
	for (int i = 0; i < tracked; i++)
	{
		if (!TitanTracking_At(client, i, kind, sizeof(kind), id, sizeof(id)) || !StrEqual(kind, "quest"))
		{
			continue;
		}
		for (int slot = 0; slot < QUESTS_MAX; slot++)
		{
			if (StrEqual(g_Quest[Quest_Index(client, slot)].id, id))
			{
				ranks[slot] = i;
			}
		}
	}
	char text[256], name[96], have[16], goal[16];
	for (int slot = 0; slot < QUESTS_MAX; slot++)
	{
		int index = Quest_Index(client, slot);
		if (ranks[slot] < 0 || !s_bLocal[index] || g_Quest[index].completedLocal)
		{
			continue;
		}
		Titan_Wrap(g_Quest[index].description, name, sizeof(name), PANEL_WRAP, 2);
		QL_Number(g_Quest[index].progress, have, sizeof(have));
		QL_Number(g_Quest[index].goal, goal, sizeof(goal));
		FormatEx(text, sizeof(text), "%s\n%s/%s\n \n", name, have, goal);
		int percent = g_Quest[index].goal > 0
			? RoundToFloor(float(g_Quest[index].progress) * 100.0 / float(g_Quest[index].goal)) : 0;
		TitanHud_OfferPanelLine(client, PANEL_OWNER, g_Quest[index].id, ranks[slot], percent, true, text);
	}
}
