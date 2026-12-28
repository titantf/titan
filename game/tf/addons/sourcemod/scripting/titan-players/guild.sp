// titan-players: a player's own guild (#1936). `!guild` shows the guild's
// contracts of this week and the members who play on our servers now, four to a
// page: GET /players/:id/guild (services/game/players-chat/guild). A pick opens
// titan-hop's "Join this server?" panel. Members with a private profile are not
// in the answer. Without a guild it shows the player's invites, which
// invites.sp answers, and where to find a guild.

#include <titan/menu>
#include <titan/perf>

#define GUILD_ROWS 4
#define GUILD_KEY_SITE 6
/** Without a guild: opens the invites. */
#define GUILD_KEY_INVITES 1
/** The website lets a guild pick three contracts a week. */
#define GUILD_CONTRACTS_MAX 3
/** Invites named on the panel; the others are counted. */
#define GUILD_INVITES_SHOWN 4
/** Characters of a line that is no row. */
#define GUILD_TEXT_WIDTH 36

enum struct GuildMate
{
	char label[96]; // "Name: server"
	char serverId[32];
	bool here;
	bool full;
}

enum struct GuildState
{
	int page;     // of the members who play, from 0
	int request;  // number of the last request: an older answer is dropped
	float since;  // when it was sent (titan-perf)
	char tag[16]; // "" without a guild
	int invites;
}

static GuildState s_Guild[MAXPLAYERS + 1];
static ArrayList s_GuildMates[MAXPLAYERS + 1]; // of GuildMate
static char s_GuildText[MAXPLAYERS + 1][256];  // the lines above the rows

void Guild_Init()
{
	RegConsoleCmd("sm_guild", Command_Guild, "See your guild: who plays now, its contracts and your invites.");
}

void Guild_OnDisconnect(int client)
{
	delete s_GuildMates[client];
	s_GuildText[client][0] = '\0';
	GuildState fresh;
	s_Guild[client] = fresh;
}

public Action Command_Guild(int client, int args)
{
	if (Players_IsHuman(client))
	{
		s_Guild[client].page = 0;
		Guild_Load(client, 0);
	}
	return Plugin_Handled;
}

/* ---------------------------------- load ----------------------------------- */

/** Read the guild, then show it. Also "Retry" of the loading panel. */
static void Guild_Load(int client, any data)
{
	char steamId[24], path[64];
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Players_Reply(client, "Service temporarily unavailable.");
		return;
	}
	Titan_ShowLoading(client, "Loading your guild");
	Titan_LoadingRetry(client, Guild_Load);
	s_Guild[client].since = GetEngineTime();
	s_Guild[client].request = (s_Guild[client].request + 1) & 0x7FFF;
	FormatEx(path, sizeof(path), "/players/%s/guild", steamId);
	TitanAPI_Get(path, null, Guild_OnLoaded, GetClientUserId(client) | (s_Guild[client].request << 16));
}

public void Guild_OnLoaded(int status, JSON body, const char[] error, any data)
{
	int asked = data;
	int client = GetClientOfUserId(asked & 0xFFFF);
	if (client == 0 || (asked >>> 16) != s_Guild[client].request || !Titan_HideLoading(client))
	{
		return;
	}
	if (status != 200 || body == null)
	{
		Titan_LoadingFailed(client, "Your guild did not load.");
		return;
	}
	TitanPerf_Log("guild", "api", s_Guild[client].since);
	Guild_Keep(client, view_as<JSONObject>(body));
	Guild_Panel(client);
}

/** Copies the answer: it is only valid during the callback. */
static void Guild_Keep(int client, JSONObject body)
{
	delete s_GuildMates[client];
	s_GuildMates[client] = new ArrayList(sizeof(GuildMate));
	s_GuildText[client][0] = '\0';
	s_Guild[client].tag[0] = '\0';
	s_Guild[client].invites = 0;
	if (body.IsNull("guild"))
	{
		Guild_KeepInvites(client, body);
		return;
	}
	JSONObject guild = view_as<JSONObject>(body.Get("guild"));
	char name[96], line[128], shown[128];
	Guild_Text(guild, "name", name, sizeof(name));
	Guild_Text(guild, "tag", s_Guild[client].tag, sizeof(GuildState::tag));
	delete guild;
	FormatEx(line, sizeof(line), "[%s] %s", s_Guild[client].tag, name);
	TitanMenu_Fit(shown, sizeof(shown), line, GUILD_TEXT_WIDTH);
	strcopy(s_GuildText[client], sizeof(s_GuildText[]), shown);
	Guild_KeepContracts(client, body);
	Guild_KeepMates(client, body);
}

/** "Name: 340/1000, took 2/3" for each picked contract of this week. */
static void Guild_KeepContracts(int client, JSONObject body)
{
	JSONArray list = view_as<JSONArray>(body.Get("contracts"));
	int count = list != null ? list.Length : 0;
	char name[96], shown[96], progress[32];
	StrCat(s_GuildText[client], sizeof(s_GuildText[]), count > 0 ? "\nContracts this week:" : "\nNo contracts picked this week.");
	for (int i = 0; i < count && i < GUILD_CONTRACTS_MAX; i++)
	{
		JSONObject item = view_as<JSONObject>(list.Get(i));
		Guild_Text(item, "name", name, sizeof(name));
		if (item.GetBool("completed"))
		{
			strcopy(progress, sizeof(progress), "done");
		}
		else
		{
			FormatEx(progress, sizeof(progress), "%d/%d", item.GetInt("progress"), item.GetInt("goal"));
		}
		// How often the player took it, of the times one week allows (#4303).
		int taken = item.HasKey("taken") ? item.GetInt("taken") : 0;
		if (taken > 0)
		{
			Format(progress, sizeof(progress), "%s, took %d/%d", progress, taken, item.GetInt("takesMax"));
		}
		delete item;
		TitanMenu_Fit(shown, sizeof(shown), name, GUILD_TEXT_WIDTH - 4 - strlen(progress));
		Format(s_GuildText[client], sizeof(s_GuildText[]), "%s\n  %s: %s", s_GuildText[client], shown, progress);
	}
	delete list;
}

static void Guild_KeepMates(int client, JSONObject body)
{
	JSONArray list = view_as<JSONArray>(body.Get("playing"));
	GuildMate mate;
	char name[96], server[96], line[200], shown[96];
	for (int i = 0; list != null && i < list.Length; i++)
	{
		JSONObject item = view_as<JSONObject>(list.Get(i));
		Guild_Text(item, "name", name, sizeof(name));
		Guild_Text(item, "serverName", server, sizeof(server));
		item.GetString("serverId", mate.serverId, sizeof(GuildMate::serverId));
		mate.here = item.GetBool("here");
		mate.full = item.GetBool("full");
		delete item;
		char mark[12];
		if (mate.here)
		{
			strcopy(mark, sizeof(mark), " (here)");
		}
		else if (mate.full)
		{
			strcopy(mark, sizeof(mark), " (full)");
		}
		FormatEx(line, sizeof(line), "%s: %s", name, server);
		TitanMenu_Fit(shown, sizeof(shown), line, TITAN_MENU_WIDTH - strlen(mark));
		FormatEx(mate.label, sizeof(GuildMate::label), "%s%s", shown, mark);
		s_GuildMates[client].PushArray(mate);
	}
	delete list;
}

/** Without a guild: "[TAG] Name, from Bob" for each open invite. */
static void Guild_KeepInvites(int client, JSONObject body)
{
	JSONArray list = view_as<JSONArray>(body.Get("invites"));
	int count = list != null ? list.Length : 0;
	s_Guild[client].invites = count;
	char tag[16], name[96], by[96], line[224], shown[96];
	strcopy(s_GuildText[client], sizeof(s_GuildText[]), "You are in no guild.");
	StrCat(s_GuildText[client], sizeof(s_GuildText[]), count > 0 ? "\nYour invites:" : "\nNo guild has invited you yet.");
	for (int i = 0; i < count && i < GUILD_INVITES_SHOWN; i++)
	{
		JSONObject item = view_as<JSONObject>(list.Get(i));
		Guild_Text(item, "tag", tag, sizeof(tag));
		Guild_Text(item, "name", name, sizeof(name));
		Guild_Text(item, "by", by, sizeof(by));
		delete item;
		FormatEx(line, sizeof(line), "[%s] %s%s%s", tag, name, by[0] != '\0' ? ", from " : "", by);
		TitanMenu_Fit(shown, sizeof(shown), line, GUILD_TEXT_WIDTH);
		Format(s_GuildText[client], sizeof(s_GuildText[]), "%s\n  %s", s_GuildText[client], shown);
	}
	if (count > GUILD_INVITES_SHOWN)
	{
		Format(s_GuildText[client], sizeof(s_GuildText[]), "%s\n  and %d more", s_GuildText[client], count - GUILD_INVITES_SHOWN);
	}
	delete list;
}

/** One text of the answer, on one line and safe to show. */
static void Guild_Text(JSONObject item, const char[] key, char[] out, int maxlen)
{
	out[0] = '\0';
	item.GetString(key, out, maxlen);
	TitanAPI_SanitizeRemoteText(out, maxlen);
	Titan_OneLine(out);
}

/* ---------------------------------- panel ---------------------------------- */

static void Guild_Panel(int client)
{
	int count = s_GuildMates[client].Length;
	int pages = count > 0 ? (count + GUILD_ROWS - 1) / GUILD_ROWS : 1;
	if (s_Guild[client].page >= pages)
	{
		s_Guild[client].page = pages - 1;
	}
	int page = s_Guild[client].page;
	bool member = s_Guild[client].tag[0] != '\0';
	Panel panel = TitanMenu_Page("Guild", page + 1, pages);
	if (page == 0)
	{
		panel.DrawText(s_GuildText[client]);
		panel.DrawText(" ");
	}
	if (member)
	{
		Guild_DrawMates(client, panel);
	}
	else if (s_Guild[client].invites > 0)
	{
		panel.CurrentKey = GUILD_KEY_INVITES;
		panel.DrawItem("Answer your invites");
	}
	panel.CurrentKey = GUILD_KEY_SITE;
	panel.DrawItem(member ? "Guild page on titan.tf" : "Find a guild on titan.tf");
	TitanMenu_PageEnd(panel, true, page + 1 < pages);
	panel.Send(client, Guild_PanelHandler, MENU_TIME_FOREVER);
	delete panel;
}

/** The members who play now. Their server cannot be picked when it is this one or full. */
static void Guild_DrawMates(int client, Panel panel)
{
	int count = s_GuildMates[client].Length;
	panel.DrawText(count > 0 ? "Playing now, pick one to join:" : "No other member is playing now.");
	bool hop = CommandExists("sm_hop");
	int first = s_Guild[client].page * GUILD_ROWS;
	GuildMate mate;
	for (int i = 0; i < GUILD_ROWS && first + i < count; i++)
	{
		s_GuildMates[client].GetArray(first + i, mate);
		panel.CurrentKey = i + 1;
		panel.DrawItem(mate.label, hop && !mate.here && !mate.full ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	}
}

public int Guild_PanelHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select || !Players_IsHuman(client) || s_GuildMates[client] == null)
	{
		return 0;
	}
	bool member = s_Guild[client].tag[0] != '\0';
	int index = s_Guild[client].page * GUILD_ROWS + key - 1;
	if (member && key >= 1 && key <= GUILD_ROWS && index < s_GuildMates[client].Length)
	{
		Guild_Join(client, index);
	}
	else if (!member && key == GUILD_KEY_INVITES && s_Guild[client].invites > 0)
	{
		Invites_Ask(client, 0);
	}
	else if (key == GUILD_KEY_SITE)
	{
		char path[40];
		FormatEx(path, sizeof(path), "/guilds/%s", member ? s_Guild[client].tag : "discover");
		Motd_OpenSite(client, path);
		Guild_Panel(client);
	}
	else if (key == TITAN_MENU_KEY_NEXT && (s_Guild[client].page + 1) * GUILD_ROWS < s_GuildMates[client].Length)
	{
		s_Guild[client].page++;
		Guild_Panel(client);
	}
	else if (key == TITAN_MENU_KEY_BACK && s_Guild[client].page > 0)
	{
		s_Guild[client].page--;
		Guild_Panel(client);
	}
	else if (key == TITAN_MENU_KEY_BACK)
	{
		Today_Show(client);
	}
	return 0;
}

/** titan-hop shows that server and asks before the player leaves this one. */
static void Guild_Join(int client, int index)
{
	GuildMate mate;
	s_GuildMates[client].GetArray(index, mate);
	if (mate.here || mate.full || !CommandExists("sm_hop"))
	{
		Guild_Panel(client);
		return;
	}
	FakeClientCommandEx(client, "sm_hop %s", mate.serverId);
}
