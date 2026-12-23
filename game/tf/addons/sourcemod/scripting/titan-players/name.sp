// titan-players: name-change sync (legacy titan/event.sp:1204, row 174).
// A Steam name change is sent as `players.name` (clan tags masked, the
// "AFK | " tag of the idle handler removed). Changes are coalesced: only the
// last name of a 5 s window is sent; the server keeps the newest by occurredAt.
// The tag cuts a long name, so a tagged name is always read back through the
// full name remembered when the tag went on (name_pure.sp, #1451).

static char g_sSynced[MAXPLAYERS + 1][MAX_NAME_LENGTH];
static char g_sPending[MAXPLAYERS + 1][MAX_NAME_LENGTH];
static Handle g_hNameTimer[MAXPLAYERS + 1];
static char g_sFull[MAXPLAYERS + 1][MAX_NAME_LENGTH];
static int g_iFullOf[MAXPLAYERS + 1];   // userid g_sFull belongs to

void Name_Init()
{
	HookEvent("player_changename", Event_ChangeName, EventHookMode_Post);
	HookUserMessage(GetUserMessageId("SayText2"), Hook_NameChangeLine, true);
}

/**
 * The game prints "* X changed name to AFK | X" when the idle handler adds the
 * AFK tag, and the reverse when it goes. Those two lines are hidden; a real
 * name change still shows (#747). Bot renames (Legends, side quest NPCs, the
 * chat bots) and a Legend title put on or taken off a player are hidden too
 * (#1205).
 */
public Action Hook_NameChangeLine(UserMsg id, BfRead msg, const int[] players, int count, bool reliable, bool init)
{
	int author = msg.ReadByte();
	msg.ReadByte();
	char format[32];
	msg.ReadString(format, sizeof(format));
	if (StrContains(format, "Name_Change") == -1)
	{
		return Plugin_Continue;
	}
	if (author > 0 && author <= MaxClients && IsClientInGame(author) && IsFakeClient(author))
	{
		return Plugin_Handled;
	}
	char from[MAX_NAME_LENGTH], to[MAX_NAME_LENGTH];
	msg.ReadString(from, sizeof(from));
	msg.ReadString(to, sizeof(to));
	if (Name_IsLegendTitle(from) || Name_IsLegendTitle(to))
	{
		return Plugin_Handled;
	}
	if (!Name_HasTag(from) && !Name_HasTag(to))
	{
		return Plugin_Continue;
	}
	char full[MAX_NAME_LENGTH];
	Name_Remembered(author, full, sizeof(full));
	Name_Resolve(from, sizeof(from), full);
	Name_Resolve(to, sizeof(to), full);
	// A Legend title can sit behind the AFK tag.
	if (Name_IsLegendTitle(from) || Name_IsLegendTitle(to))
	{
		return Plugin_Handled;
	}
	return StrEqual(from, to) ? Plugin_Handled : Plugin_Continue;
}

void Name_OnDisconnect(int client)
{
	g_sSynced[client][0] = '\0';
	g_sPending[client][0] = '\0';
	if (g_hNameTimer[client] != null)
	{
		KillTimer(g_hNameTimer[client]);
		g_hNameTimer[client] = null;
	}
}

/** A Legends title, "Legend IV · Name" (titan-legends Legends_Title). */
static bool Name_IsLegendTitle(const char[] name)
{
	return StrContains(name, "Legend ") == 0 && StrContains(name, " · ") != -1;
}

/**
 * The player's name before the AFK tag went on: TF2 cuts "AFK | name" at 31
 * bytes, so the tagged name can not give it back (#1451). Kept with the userid
 * and not cleared on disconnect, because the userid and the tag can both live
 * through a map change.
 */
void Name_Remember(int client, const char[] full)
{
	strcopy(g_sFull[client], sizeof(g_sFull[]), full);
	g_iFullOf[client] = GetClientUserId(client);
}

/** The remembered name of this player, or "" when there is none. */
void Name_Remembered(int client, char[] full, int maxlen)
{
	full[0] = '\0';
	if (client > 0 && client <= MaxClients && IsClientConnected(client)
		&& g_iFullOf[client] == GetClientUserId(client))
	{
		strcopy(full, maxlen, g_sFull[client]);
	}
}

/** The name sent with session.start is the baseline (no event for it). */
void Name_OnPlayerLoaded(int client)
{
	if (g_sSynced[client][0] == '\0')
	{
		char full[MAX_NAME_LENGTH];
		Name_Remembered(client, full, sizeof(full));
		GetClientName(client, g_sSynced[client], sizeof(g_sSynced[]));
		Name_Resolve(g_sSynced[client], sizeof(g_sSynced[]), full);
	}
}

public void Event_ChangeName(Event event, const char[] eventName, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (!Players_IsHuman(client))
	{
		return;
	}
	char name[MAX_NAME_LENGTH], full[MAX_NAME_LENGTH];
	event.GetString("newname", name, sizeof(name));
	Name_Remembered(client, full, sizeof(full));
	Name_Resolve(name, sizeof(name), full); // never the cut name (#1451)
	if (name[0] == '\0' || StrEqual(name, g_sSynced[client]))
	{
		g_sPending[client][0] = '\0';
		return;
	}
	strcopy(g_sPending[client], sizeof(g_sPending[]), name);
	if (g_hNameTimer[client] == null)
	{
		g_hNameTimer[client] = CreateTimer(5.0, Timer_SyncName, GetClientUserId(client));
	}
}

public Action Timer_SyncName(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0)
	{
		return Plugin_Stop;
	}
	g_hNameTimer[client] = null;
	if (g_sPending[client][0] == '\0' || !g_bApi)
	{
		return Plugin_Stop;
	}
	JSONObject payload = new JSONObject();
	// Never send the event without its name: the API rejects it (#825).
	if (payload.SetString("name", g_sPending[client])
		&& TitanAPI_Emit(client, TITAN_EV_PLAYERS_NAME, payload, TITAN_EV_PLAYERS_NAME_FLAGS))
	{
		strcopy(g_sSynced[client], sizeof(g_sSynced[]), g_sPending[client]);
		LogMessage("%L was renamed to %s.", client, g_sPending[client]);
	}
	delete payload;
	g_sPending[client][0] = '\0';
	return Plugin_Stop;
}
