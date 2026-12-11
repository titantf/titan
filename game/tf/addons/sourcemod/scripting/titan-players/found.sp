// titan-players: the found-items inbox on join (TF2's "You have found a new
// item!"). Items that reached the player while they were away (gifts, rewards,
// staff grants, drops settled after they left) wait on the server until the
// website or a game shows them. A few seconds after the first live load the
// plugin emits `items.found.claim`; the server marks the oldest unseen entries
// seen in game and returns exactly those, so what the website showed is never
// printed here and what is printed here never shows on the website.
// Each item is printed to that player only, in its rarity colour:
// "You have found: <Item>", a gift "<Name> has sent you: <Item>".
// Server without this plugin version: the entries simply wait for the website.

#define FOUND_CLAIM_DELAY 6.0
#define FOUND_MAX_LINES 8

void Found_OnPlayerLoaded(int client)
{
	if (!g_bApi || !Players_IsHuman(client))
	{
		return;
	}
	CreateTimer(FOUND_CLAIM_DELAY, Timer_FoundClaim, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_FoundClaim(Handle timer, int userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || !g_bApi || !Players_IsHuman(client) || !TitanAPI_IsPlayerLoaded(client))
	{
		return Plugin_Stop;
	}
	JSONObject payload = new JSONObject();
	TitanAPI_Emit(client, TITAN_EV_ITEMS_FOUND_CLAIM, payload, TITAN_EV_ITEMS_FOUND_CLAIM_FLAGS);
	delete payload;
	return Plugin_Stop;
}

/** The verb of a way of getting an item (FOUND_METHODS of @hype/contracts/found). */
static void Found_Verb(const char[] method, char[] out, int maxlen)
{
	if (StrEqual(method, "drop"))
	{
		strcopy(out, maxlen, "found");
	}
	else if (StrEqual(method, "crate"))
	{
		strcopy(out, maxlen, "unboxed");
	}
	else if (StrEqual(method, "staff"))
	{
		strcopy(out, maxlen, "been given");
	}
	else
	{
		strcopy(out, maxlen, "earned");
	}
}

static void Found_Print(int client, JSONObject item)
{
	char name[128], quality[32], method[16], from[64], color[16], verb[16];
	item.GetString("name", name, sizeof(name));
	item.GetString("quality", quality, sizeof(quality));
	item.GetString("method", method, sizeof(method));
	from[0] = '\0';
	if (item.HasKey("from") && !item.IsNull("from"))
	{
		item.GetString("from", from, sizeof(from));
	}
	TitanAPI_SanitizeRemoteText(name, sizeof(name));
	TitanAPI_SanitizeRemoteText(quality, sizeof(quality));
	TitanAPI_SanitizeRemoteText(from, sizeof(from));
	Titan_RemoveHexColors(name, sizeof(name));
	if (name[0] == '\0')
	{
		return;
	}
	TitanItems_RarityColor(quality, color, sizeof(color));
	if (StrEqual(method, "gift") && from[0] != '\0')
	{
		PrintToChat(client, "\x0799CCFF%s %shas sent you: \x07%s%s", from, C_WHITE, color, name);
		return;
	}
	Found_Verb(method, verb, sizeof(verb));
	PrintToChat(client, "%sYou have %s: \x07%s%s", C_WHITE, verb, color, name);
}

void Found_OnEventResult(const char[] type, const char[] steamId64, TitanEventStatus status, JSONObject result)
{
	// A duplicate carries the first result, which the player never saw.
	if (!StrEqual(type, TITAN_EV_ITEMS_FOUND_CLAIM) || result == null
		|| (status != TitanEvent_Applied && status != TitanEvent_Duplicate))
	{
		return;
	}
	int client = TitanAPI_FindClientBySteamId64(steamId64);
	if (client == 0 || !Players_IsHuman(client))
	{
		return;
	}
	JSONArray items = view_as<JSONArray>(result.Get("items"));
	if (items == null)
	{
		return;
	}
	int count = items.Length;
	for (int i = 0; i < count && i < FOUND_MAX_LINES; i++)
	{
		JSONObject item = view_as<JSONObject>(items.Get(i));
		Found_Print(client, item);
		delete item;
	}
	delete items;
	if (count > FOUND_MAX_LINES)
	{
		PrintToChat(client, "%sAnd %d more. Open your backpack on titan.tf to see them all.", C_WHITE, count - FOUND_MAX_LINES);
	}
	if (count == 1)
	{
		PrintHintText(client, "You have a new item!");
	}
	else if (count > 1)
	{
		PrintHintText(client, "You have %d new items!", count);
	}
	if (count > 0)
	{
		EmitSoundToClient(client, "ui/quest_alert.wav");
	}
}
