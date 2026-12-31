// titan-players: the look report (`players.look`) behind "Worn in game" on the
// profile at titan.tf: which of their own cosmetics a player wears as a class.
//
// Read on the server only, from the wearables the game already gave the player,
// a moment after they spawn. Nothing is asked from or sent to the client. Each
// look is sent once: the same class in the same items is not sent again, also
// after a map change. A reloaded plugin may send it once more (the server only
// stores the newest).
//
// Only items of the player's own TF2 backpack count: they have an item id. What
// a server plugin puts on a player (event hats, zombie skins) has none.

#define LOOK_DELAY 1.0
/** Looks remembered before the list starts over (a long server uptime). */
#define LOOK_SEEN_MAX 8192

static StringMap g_LookSent; // "<account id>:<class>" -> fingerprint
static Handle g_hLookTimer[MAXPLAYERS + 1];

void Look_Init()
{
	g_LookSent = new StringMap();
	HookEvent("player_spawn", Event_LookSpawn, EventHookMode_Post);
}

void Look_OnDisconnect(int client)
{
	if (g_hLookTimer[client] != null)
	{
		KillTimer(g_hLookTimer[client]);
		g_hLookTimer[client] = null;
	}
}

public void Event_LookSpawn(Event event, const char[] eventName, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (!g_bApi || !g_bAttrib || !Players_IsHuman(client) || g_hLookTimer[client] != null)
	{
		return;
	}
	g_hLookTimer[client] = CreateTimer(LOOK_DELAY, Timer_ReportLook, GetClientUserId(client));
}

public Action Timer_ReportLook(Handle timer, int userid)
{
	Players_TimerEnded(g_hLookTimer, timer);
	int client = GetClientOfUserId(userid);
	if (client == 0)
	{
		return Plugin_Stop;
	}
	if (Look_CanReport(client))
	{
		Look_Report(client);
	}
	return Plugin_Stop;
}

static bool Look_CanReport(int client)
{
	if (!g_bApi || !g_bAttrib || !TF2Attrib_IsReady() || !Players_IsHuman(client)
		|| !IsPlayerAlive(client) || !TitanAPI_IsPlayerLoaded(client))
	{
		return false;
	}
	TFTeam team = TF2_GetClientTeam(client);
	if (team != TFTeam_Red && team != TFTeam_Blue)
	{
		return false;
	}
	// Bosses, props and players in robot form do not look like themselves.
	return Players_IsNormalMode() && !(Players_IsMvM() && GetClientTeam(client) != Titan_HumanTeam());
}

static void Look_Report(int client)
{
	char className[16];
	Look_ClassName(view_as<int>(TF2_GetPlayerClass(client)), className, sizeof(className));
	if (className[0] == '\0')
	{
		return;
	}
	LookEntry entries[LOOK_ITEMS_MAX];
	int count = Look_Collect(client, entries);
	if (count == 0)
	{
		return;
	}
	Look_Sort(entries, count);

	char key[32];
	FormatEx(key, sizeof(key), "%d:%s", GetSteamAccountID(client), className);
	int hash = Look_Fingerprint(entries, count);
	int sent;
	if (g_LookSent.GetValue(key, sent) && sent == hash)
	{
		return;
	}

	JSONObject payload = new JSONObject();
	JSONArray items = new JSONArray();
	for (int i = 0; i < count; i++)
	{
		JSONObject item = Look_Item(entries[i]);
		items.Push(item);
		delete item;
	}
	payload.SetString("class", className);
	payload.SetString("team", TF2_GetClientTeam(client) == TFTeam_Blue ? "blu" : "red");
	payload.Set("items", items);
	delete items;
	if (TitanAPI_Emit(client, TITAN_EV_PLAYERS_LOOK, payload, TITAN_EV_PLAYERS_LOOK_FLAGS))
	{
		if (g_LookSent.Size >= LOOK_SEEN_MAX)
		{
			g_LookSent.Clear();
		}
		g_LookSent.SetValue(key, hash);
	}
	delete payload;
}

static JSONObject Look_Item(const LookEntry entry)
{
	JSONObject item = new JSONObject();
	item.SetInt("def", entry.def);
	item.SetInt("quality", entry.quality);
	if (entry.effect > 0)
	{
		item.SetInt("effect", entry.effect);
	}
	if (entry.paint > 0)
	{
		item.SetInt("paint", entry.paint);
	}
	if (entry.paint2 > 0)
	{
		item.SetInt("paint2", entry.paint2);
	}
	if (entry.style >= 0)
	{
		item.SetInt("style", entry.style);
	}
	if (entry.model[0] != '\0')
	{
		item.SetString("model", entry.model);
	}
	return item;
}

/** The wearables on the player that come from their own backpack; never a gold copy of the Golden skin. */
static int Look_Collect(int client, LookEntry entries[LOOK_ITEMS_MAX])
{
	int count = 0;
	int entity = -1;
	while (count < LOOK_ITEMS_MAX && (entity = FindEntityByClassname(entity, "tf_wearable*")) != -1)
	{
		if (GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") == client && !TitanSkinCopy_Is(entity) && Look_IsOwnItem(client, entity)
			&& Look_Read(entity, entries[count]))
		{
			count++;
		}
	}
	return count;
}

static bool Look_IsOwnItem(int client, int entity)
{
	char classname[32];
	GetEntityClassname(entity, classname, sizeof(classname));
	if (StrEqual(classname, "tf_wearable_vm") || !HasEntProp(entity, Prop_Send, "m_iItemIDHigh"))
	{
		return false;
	}
	if (HasEntProp(entity, Prop_Send, "m_bDisguiseWearable") && GetEntProp(entity, Prop_Send, "m_bDisguiseWearable"))
	{
		return false;
	}
	int high = GetEntProp(entity, Prop_Send, "m_iItemIDHigh");
	int low = GetEntProp(entity, Prop_Send, "m_iItemIDLow");
	if ((high == 0 && low == 0) || (high == -1 && low == -1))
	{
		return false;
	}
	int account = GetEntProp(entity, Prop_Send, "m_iAccountID");
	return account == 0 || account == GetSteamAccountID(client);
}

static bool Look_Read(int entity, LookEntry entry)
{
	entry.Reset();
	entry.def = GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex");
	if (entry.def < 1 || entry.def > 65535)
	{
		return false;
	}
	entry.quality = GetEntProp(entity, Prop_Send, "m_iEntityQuality");
	if (entry.quality < 0 || entry.quality > 255)
	{
		entry.quality = 0;
	}
	char model[PLATFORM_MAX_PATH];
	GetEntPropString(entity, Prop_Data, "m_ModelName", model, sizeof(model));
	Look_ModelPath(model, entry.model, sizeof(entry.model));

	int ids[16];
	float values[16];
	int count = TF2Attrib_GetSOCAttribs(entity, ids, values);
	for (int i = 0; i < count && i < sizeof(ids); i++)
	{
		entry.Attribute(ids[i], values[i]);
	}
	return true;
}
