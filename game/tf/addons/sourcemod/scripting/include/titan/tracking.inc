// What the player tracks on the side panel (#748): one ordered list per
// player of open contracts, quests, challenges and the Team Contract, the
// private `tracking` snapshot section ({ autoTrack, items: [{ id, kind }],
// max }). The website and the in-game menus change the same list; untracked
// things still count, they are only hidden from the side panel. Callers guard
// with their own titan-api flag (these stocks call titan-api natives).

#if defined _titan_tracking_included
 #endinput
#endif
#define _titan_tracking_included

#include <titan/api>
#include <titan/events/challenges-contracts>

/** Most things the side panel shows at once (TRACK_MAX in the game contract). */
#define TITAN_TRACK_MAX 4

/**
 * Side-panel order of the tracked thing at `rank`: every tracked block (Team
 * Contract, contract, challenges) shares 20..23, so they show in the player's
 * order, after the mission blocks (10, 11) and before supply (110).
 */
#define TITAN_TRACK_ORDER(%1) (20 + (%1))

/** Things in the player's tracked list, -1 before the section is there (old API, not loaded yet). */
stock int TitanTracking_Count(int client)
{
	int max;
	if (!TitanAPI_GetInt(client, "tracking.max", max))
	{
		return -1;
	}
	int count = TitanAPI_GetArrayLength(client, "tracking.items");
	if (count < 0)
	{
		return 0;
	}
	return max > 0 && count > max ? max : count;
}

/** The kind and id of the tracked thing at `rank` (0 is the top of the side panel). */
stock bool TitanTracking_At(int client, int rank, char[] kind, int kindLen, char[] id, int idLen)
{
	char path[48];
	FormatEx(path, sizeof(path), "tracking.items.%d.kind", rank);
	if (!TitanAPI_GetString(client, path, kind, kindLen))
	{
		return false;
	}
	FormatEx(path, sizeof(path), "tracking.items.%d.id", rank);
	return TitanAPI_GetString(client, path, id, idLen);
}

/**
 * Where `kind` / `id` sits in the player's tracked list: 0 is the top of the
 * side panel, -1 untracked. Before the section is there everything counts as
 * tracked at `fallback`, as before #748.
 */
stock int TitanTracking_Rank(int client, const char[] kind, const char[] id, int fallback = 0)
{
	int count = TitanTracking_Count(client);
	if (count < 0)
	{
		return fallback;
	}
	char itemKind[16], itemId[40];
	for (int i = 0; i < count; i++)
	{
		if (TitanTracking_At(client, i, itemKind, sizeof(itemKind), itemId, sizeof(itemId))
			&& StrEqual(itemKind, kind) && StrEqual(itemId, id))
		{
			return i;
		}
	}
	return -1;
}

stock bool TitanTracking_Is(int client, const char[] kind, const char[] id)
{
	return TitanTracking_Rank(client, kind, id) >= 0;
}

/** Track or untrack one thing (`tracking.set`); false when the event could not be queued. */
stock bool TitanTracking_Set(int client, const char[] kind, const char[] id, bool tracked)
{
	JSONObject payload = new JSONObject();
	payload.SetString("id", id);
	payload.SetString("kind", kind);
	payload.SetBool("tracked", tracked);
	bool sent = TitanAPI_Emit(client, TITAN_EV_TRACKING_SET, payload, TITAN_EV_TRACKING_SET_FLAGS);
	delete payload;
	return sent;
}

/**
 * Show a change at once in the local copy of the section (the next refresh
 * wins, so a refused change comes back): untracked drops out, tracked joins
 * the end while there is room.
 */
stock void TitanTracking_PatchLocal(int client, const char[] kind, const char[] id, bool tracked)
{
	int max;
	if (!TitanAPI_GetInt(client, "tracking.max", max))
	{
		return;
	}
	JSONArray items = new JSONArray();
	int count = TitanTracking_Count(client);
	char itemKind[16], itemId[40];
	bool listed = false;
	for (int i = 0; i < count; i++)
	{
		if (!TitanTracking_At(client, i, itemKind, sizeof(itemKind), itemId, sizeof(itemId)))
		{
			continue;
		}
		if (StrEqual(itemKind, kind) && StrEqual(itemId, id))
		{
			listed = true;
			if (!tracked)
			{
				continue;
			}
		}
		TitanTracking_PushItem(items, itemKind, itemId);
	}
	if (tracked && !listed && items.Length < max)
	{
		TitanTracking_PushItem(items, kind, id);
	}
	TitanAPI_PatchLocal(client, "tracking.items", items);
	delete items;
}

stock void TitanTracking_PushItem(JSONArray items, const char[] kind, const char[] id)
{
	JSONObject item = new JSONObject();
	item.SetString("id", id);
	item.SetString("kind", kind);
	items.Push(item);
	delete item;
}

/**
 * The hint after Track or Untrack. The side panel shows only what can progress
 * on this map (#1419): `here` = the thing just tracked can.
 */
stock void TitanTracking_Hint(int client, bool tracked, bool here)
{
	if (!tracked)
	{
		PrintHintText(client, "Contract untracked.\nIt still counts, hidden from the side panel.");
	}
	else if (here)
	{
		PrintHintText(client, "Contract tracked.\nIt shows on the side panel.");
	}
	else
	{
		PrintHintText(client, "Contract tracked.\nIt shows on maps where it can progress.");
	}
}

/** The hint for a refused change: the list is full, or the thing is no longer open. */
stock void TitanTracking_Refused(int client, const char[] code)
{
	if (StrEqual(code, "TRACK_LIMIT"))
	{
		PrintHintText(client, "You can track up to %d at once.\nUntrack one first: untracked ones still count.", TITAN_TRACK_MAX);
	}
	else if (StrEqual(code, "NOT_FOUND"))
	{
		PrintHintText(client, "That is no longer open.");
	}
	else
	{
		PrintHintText(client, "Could not change tracking.\nPlease try again later.");
	}
}
