// titan-hop: the shared hop list (`GET /servers/hop`). One copy for every
// player, refreshed at most every HOP_REFRESH_SECONDS: a menu open or an
// advert older than that triggers one request, and everyone who asked while
// it was in flight is answered when it lands. After a failed refresh the last
// good list keeps serving for HOP_STALE_SECONDS, then the menu says the list
// is unavailable. The list is already in recommendation order (website side).

ArrayList g_Servers;       // HopServer, in recommendation order
ArrayList g_Regions;       // HopGroup, the caller's region first
ArrayList g_Modes;         // HopGroup, most players first
ArrayList g_Partners;      // HopPartner (Renown), bottom of the menu and under their mode
char g_sAdvertId[32];      // server the advert should name, "" = none
int g_iFetchedAt;          // GetTime() of the last good list, 0 = none

static bool s_bFetching;
static int s_iFetchStartedAt;
static ArrayList s_Waiters;   // userids waiting for the list; 0 = the advert, HOP_WAITER_AFK = the AFK offers

/** Asks for the list for the offers to AFK players (afk_offer.sp). */
#define HOP_WAITER_AFK -1

/** A request with no answer after this long is considered lost (titan-api reloaded). */
#define HOP_FETCH_LOST_SECONDS 60

void Cache_Init()
{
	g_Servers = new ArrayList(sizeof(HopServer));
	g_Regions = new ArrayList(sizeof(HopGroup));
	g_Modes = new ArrayList(sizeof(HopGroup));
	g_Partners = new ArrayList(sizeof(HopPartner));
	s_Waiters = new ArrayList();
}

/**
 * Answer `client` (0 = the advert, HOP_WAITER_AFK = the AFK offers) with the list: at once when
 * it is fresh, else after one refresh. Menu_OnList / Advert_OnList / AfkOffer_OnList get `usable` = false
 * when there is no list young enough to show.
 */
void Cache_Request(int client)
{
	if (client > 0)
	{
		// A fresh list answers below, before the first frame is drawn.
		Titan_ShowLoading(client);
		Titan_LoadingRetry(client, Menu_Retry);
	}
	int now = GetTime();
	int waiter = client > 0 ? GetClientUserId(client) : client;
	if (g_iFetchedAt > 0 && now - g_iFetchedAt < HOP_REFRESH_SECONDS)
	{
		Cache_Deliver(waiter, true);
		return;
	}
	if (s_Waiters.FindValue(waiter) == -1)
	{
		s_Waiters.Push(waiter);
	}
	if (s_bFetching && now - s_iFetchStartedAt < HOP_FETCH_LOST_SECONDS)
	{
		return;
	}
	if (!g_bApi)
	{
		Cache_Finish(false);
		return;
	}
	s_bFetching = true;
	s_iFetchStartedAt = now;
	TitanAPI_Get("/servers/hop", null, Cache_OnList);
}

public void Cache_OnList(int httpStatus, JSON body, const char[] error, any data)
{
	s_bFetching = false;
	bool fresh = httpStatus == 200 && body != null && Cache_Parse(view_as<JSONObject>(body));
	if (!fresh)
	{
		LogMessage("Server hop list refresh failed (HTTP %d %s)", httpStatus, error);
	}
	Cache_Finish(fresh);
}

static void Cache_Finish(bool fresh)
{
	bool usable = fresh || (g_iFetchedAt > 0 && GetTime() - g_iFetchedAt <= HOP_STALE_SECONDS);
	ArrayList waiters = s_Waiters.Clone();
	s_Waiters.Clear();
	for (int i = 0; i < waiters.Length; i++)
	{
		Cache_Deliver(waiters.Get(i), usable);
	}
	delete waiters;
}

static void Cache_Deliver(int userId, bool usable)
{
	if (userId == 0)
	{
		Advert_OnList(usable);
		return;
	}
	if (userId == HOP_WAITER_AFK)
	{
		AfkOffer_OnList(usable);
		return;
	}
	int client = GetClientOfUserId(userId);
	if (Hop_IsHuman(client))
	{
		Menu_OnList(client, usable);
	}
}

/** Website text for a menu: sanitised, and ';' (the modes separator) made ','. */
static void Cache_Clean(char[] text, int maxlen)
{
	TitanAPI_SanitizeRemoteText(text, maxlen);
	ReplaceString(text, maxlen, ";", ",");
}

static void Cache_ReadString(JSONObject row, const char[] key, char[] out, int maxlen)
{
	if (!row.HasKey(key) || row.IsNull(key) || !row.GetString(key, out, maxlen))
	{
		out[0] = '\0';
	}
	Cache_Clean(out, maxlen);
}

int Cache_ReadInt(JSONObject row, const char[] key)
{
	return row.HasKey(key) && !row.IsNull(key) ? row.GetInt(key) : 0;
}

bool Cache_ReadBool(JSONObject row, const char[] key)
{
	return row.HasKey(key) && !row.IsNull(key) && row.GetBool(key);
}

static void Cache_ReadServer(JSONObject row, HopServer server)
{
	Cache_ReadString(row, "id", server.id, sizeof(server.id));
	Cache_ReadString(row, "name", server.name, sizeof(server.name));
	// The address is not shown as text: join.sp only accepts host[:port] characters.
	if (!row.GetString("address", server.address, sizeof(server.address)))
	{
		server.address[0] = '\0';
	}
	Cache_ReadString(row, "map", server.map, sizeof(server.map));
	Cache_ReadString(row, "region", server.region, sizeof(server.region));
	Cache_ReadString(row, "regionName", server.regionName, sizeof(server.regionName));
	Cache_ReadString(row, "place", server.place, sizeof(server.place));
	server.players = Cache_ReadInt(row, "players");
	server.bots = Cache_ReadInt(row, "bots");
	server.slots = Cache_ReadInt(row, "slots");
	server.free = Cache_ReadInt(row, "free");
	server.reserved = Cache_ReadInt(row, "reserved");
	server.full = Cache_ReadBool(row, "full");
	server.locked = Cache_ReadBool(row, "locked");
	server.online = Cache_ReadBool(row, "online");
	server.here = Cache_ReadBool(row, "here");

	strcopy(server.modes, sizeof(server.modes), ";");
	JSONArray modes = row.HasKey("modes") ? view_as<JSONArray>(row.Get("modes")) : null;
	char mode[64];
	for (int i = 0; modes != null && i < modes.Length; i++)
	{
		if (modes.GetString(i, mode, sizeof(mode)))
		{
			Cache_Clean(mode, sizeof(mode));
			StrCat(server.modes, sizeof(server.modes), mode);
			StrCat(server.modes, sizeof(server.modes), ";");
		}
	}
	delete modes;
}

static void Cache_ReadGroups(JSONArray rows, ArrayList out)
{
	out.Clear();
	HopGroup group;
	for (int i = 0; i < rows.Length; i++)
	{
		JSONObject row = view_as<JSONObject>(rows.Get(i));
		Cache_ReadString(row, "key", group.key, sizeof(group.key));
		Cache_ReadString(row, "name", group.name, sizeof(group.name));
		group.players = Cache_ReadInt(row, "players");
		group.servers = Cache_ReadInt(row, "servers");
		out.PushArray(group, sizeof(group));
		delete row;
	}
}

static void Cache_ReadPartners(JSONArray rows)
{
	g_Partners.Clear();
	HopPartner partner;
	for (int i = 0; i < rows.Length; i++)
	{
		JSONObject row = view_as<JSONObject>(rows.Get(i));
		Cache_ReadString(row, "key", partner.key, sizeof(partner.key));
		Cache_ReadString(row, "name", partner.name, sizeof(partner.name));
		Cache_ReadString(row, "title", partner.title, sizeof(partner.title));
		Cache_ReadString(row, "text", partner.text, sizeof(partner.text));
		Cache_ReadString(row, "mode", partner.mode, sizeof(partner.mode));
		Cache_ReadString(row, "website", partner.website, sizeof(partner.website));
		// Not shown as text: join.sp only accepts host[:port] characters.
		if (row.IsNull("address") || !row.GetString("address", partner.address, sizeof(partner.address)))
		{
			partner.address[0] = '\0';
		}
		partner.players = Cache_ReadInt(row, "players");
		partner.slots = Cache_ReadInt(row, "slots");
		g_Partners.PushArray(partner, sizeof(partner));
		delete row;
	}
}

static bool Cache_Parse(JSONObject root)
{
	if (!root.HasKey("servers") || !root.HasKey("regions") || !root.HasKey("modes"))
	{
		return false;
	}
	JSONArray servers = view_as<JSONArray>(root.Get("servers"));
	JSONArray regions = view_as<JSONArray>(root.Get("regions"));
	JSONArray modes = view_as<JSONArray>(root.Get("modes"));
	g_Servers.Clear();
	HopServer server;
	for (int i = 0; i < servers.Length; i++)
	{
		JSONObject row = view_as<JSONObject>(servers.Get(i));
		Cache_ReadServer(row, server);
		g_Servers.PushArray(server, sizeof(server));
		delete row;
	}
	Cache_ReadGroups(regions, g_Regions);
	Cache_ReadGroups(modes, g_Modes);
	JSONArray partners = root.HasKey("partners") ? view_as<JSONArray>(root.Get("partners")) : null;
	if (partners != null)
	{
		Cache_ReadPartners(partners);
		delete partners;
	}
	else
	{
		g_Partners.Clear();
	}
	Cache_ReadString(root, "advert", g_sAdvertId, sizeof(g_sAdvertId));
	delete servers;
	delete regions;
	delete modes;
	g_iFetchedAt = GetTime();
	return true;
}

/** The cached row of a server id (false when it left the list). */
bool Cache_FindServer(const char[] id, HopServer server)
{
	for (int i = 0; i < g_Servers.Length; i++)
	{
		g_Servers.GetArray(i, server, sizeof(server));
		if (StrEqual(server.id, id))
		{
			return true;
		}
	}
	return false;
}

/** The cached partner with this key (false when it left the list). */
bool Cache_FindPartner(const char[] key, HopPartner partner)
{
	for (int i = 0; i < g_Partners.Length; i++)
	{
		g_Partners.GetArray(i, partner, sizeof(partner));
		if (StrEqual(partner.key, key))
		{
			return true;
		}
	}
	return false;
}

/** True when `server` belongs to the mode titled `mode`. */
bool Cache_HasMode(const HopServer server, const char[] mode)
{
	char needle[72];
	Format(needle, sizeof(needle), ";%s;", mode);
	return StrContains(server.modes, needle, false) != -1;
}

/** Servers and human players online across the network. */
void Cache_Totals(int &servers, int &players)
{
	servers = 0;
	players = 0;
	HopServer server;
	for (int i = 0; i < g_Servers.Length; i++)
	{
		g_Servers.GetArray(i, server, sizeof(server));
		if (server.online)
		{
			servers++;
			players += server.players;
		}
	}
}
