// titan-hud: the ranking of the side panel's Auto mode (#1419), with no game
// state. Included by titan-hud.sp after pages.sp, and by
// tests/test-titan-hud.sp. The order, most important first:
//   1. live: anything with a timer or a call to act (Team Contract, supply,
//      reanimators), in the panel's own line order;
//   2. the spectators, while someone watches;
//   3. progress: the tracked contracts, quests and challenges, the closest to
//      complete first, then in the player's own order. What cannot progress here
//      is left out.
// Auto only orders: it never adds what the player does not track. The blocks are
// drawn like any other panel, whole and in pages (`panelMode`, pages.sp). The
// panel stays calm: tracked blocks keep their place until the next re-sort
// (AUTO_SORT_EVERY).

#define AUTO_KEY_LEN 80
#define AUTO_SORT_EVERY 8.0      // seconds a tracked block keeps its place
#define AUTO_NOT_HELD 999

#define AUTO_TIER_LIVE 0
#define AUTO_TIER_SPECTATORS 1
#define AUTO_TIER_PROGRESS 2

// Block orders: tracked items as TITAN_TRACK_ORDER (include/titan/tracking.inc).
#define AUTO_TRACKED_FIRST 20
#define AUTO_TRACKED_LAST 29

/** One block that may show in Auto mode. */
enum struct AutoItem
{
	char key[AUTO_KEY_LEN];      // "<owner>:<id>", first: ArrayList.FindString reads it
	char owner[PANEL_MAX_OWNER];
	int tier;
	int order;                   // live: the line's order; progress: place in the tracked list, -1 = not tracked
	int percent;                 // progress: 0 to 100
	bool here;                   // can progress in this mode and on this map
	int held;                    // place at the last redraw, AUTO_NOT_HELD = free to move
	char text[PANEL_MAX_TEXT];
}

/** A line set with TitanHud_SetPanelLine as an Auto block. */
void Auto_FromLine(PanelLine line, AutoItem item)
{
	FormatEx(item.key, AUTO_KEY_LEN, "%s:%d", line.owner, line.order);
	strcopy(item.owner, PANEL_MAX_OWNER, line.owner);
	strcopy(item.text, PANEL_MAX_TEXT, line.text);
	item.tier = AUTO_TIER_LIVE;
	item.order = line.order;
	item.here = true;
	// Contract and challenge plugins built before Auto send lines, not offers.
	if (line.order >= AUTO_TRACKED_FIRST && line.order <= AUTO_TRACKED_LAST
		&& (StrEqual(line.owner, "contracts") || StrEqual(line.owner, "challenges")))
	{
		item.tier = AUTO_TIER_PROGRESS;
		item.order = line.order - AUTO_TRACKED_FIRST;
	}
}

int Auto_Compare(int index1, int index2, Handle array, Handle hndl)
{
	ArrayList items = view_as<ArrayList>(array);
	AutoItem a, b;
	items.GetArray(index1, a, sizeof(a));
	items.GetArray(index2, b, sizeof(b));
	if (a.tier != b.tier)
	{
		return a.tier < b.tier ? -1 : 1;
	}
	if (a.tier == AUTO_TIER_PROGRESS)
	{
		if (a.held != b.held)
		{
			return a.held < b.held ? -1 : 1;
		}
		if (a.percent != b.percent)
		{
			return a.percent > b.percent ? -1 : 1;
		}
	}
	if (a.order != b.order)
	{
		return a.order < b.order ? -1 : 1;
	}
	return strcmp(a.key, b.key);
}

/**
 * Leave out what is not tracked or cannot progress here and put the rest in
 * order. `held` has the keys of the last redraw in order (Auto_Blocks fills it);
 * `resort` lets the tracked blocks move.
 */
void Auto_Rank(ArrayList items, ArrayList held, bool resort)
{
	AutoItem item;
	for (int i = items.Length - 1; i >= 0; i--)
	{
		items.GetArray(i, item, sizeof(item));
		if (item.tier == AUTO_TIER_PROGRESS && (item.order < 0 || !item.here))
		{
			items.Erase(i);
			continue;
		}
		int place = held.FindString(item.key);
		item.held = resort || place == -1 ? AUTO_NOT_HELD : place;
		items.SetArray(i, item, sizeof(item));
	}
	items.SortCustom(Auto_Compare);
}

/** The ranked items as blocks for the pages (pages.sp). */
void Auto_Blocks(ArrayList items, ArrayList held, ArrayList blocks)
{
	held.Clear();
	bool team = false;
	AutoItem item;
	for (int i = 0; i < items.Length; i++)
	{
		items.GetArray(i, item, sizeof(item));
		int order = item.order;
		if (item.tier == AUTO_TIER_SPECTATORS)
		{
			order = ORDER_SPECTATORS;
		}
		else if (item.tier == AUTO_TIER_PROGRESS)
		{
			order = AUTO_TRACKED_FIRST + item.order;
		}
		Panel_AddLine(blocks, item.key, item.owner, order, item.text, team);
		held.PushString(item.key);
	}
}
