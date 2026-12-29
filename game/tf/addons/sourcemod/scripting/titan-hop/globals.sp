// titan-hop: shared state, cvars and the row types of the hop list.

/** Refresh the shared list at most this often (contract HOP_REFRESH_SECONDS). */
#define HOP_REFRESH_SECONDS 15
/** After a failed refresh, keep showing a list at most this old (seconds). */
#define HOP_STALE_SECONDS 300
/** Characters of a server name shown in a menu row. */
#define HOP_ROW_NAME_CHARS 30
/** Rows of the Recommended page (one menu page). */
#define HOP_RECOMMENDED_MAX 7
/** Nearest_Rank of a region the player's list does not name (after every named one). */
#define HOP_NEAR_OTHER 99

/** One server of `GET /servers/hop` (text already sanitised). */
enum struct HopServer
{
	char id[32];
	char name[96];
	char address[64];
	char map[64];
	char region[16];
	char regionName[64];
	/** Where it runs ("VA", "DE", "HK"; #1138), "" from an older API. */
	char place[8];
	/** Mode titles joined as ";a;b;" (titles never contain ';', see Cache_Clean). */
	char modes[256];
	int players;
	int bots;
	int slots;
	int free;
	/** The last free slots, kept for Titan+ members and staff (#1479); 0 from an older API. */
	int reserved;
	bool full;
	bool locked;
	bool online;
	bool here;
}

/** A partner network (Renown for MvM), configured on the website. */
enum struct HopPartner
{
	char key[32];
	char name[64];
	char title[96];
	char text[192];
	char mode[64];
	char website[64];
	/** host[:port] of its open server, "" when none is open. */
	char address[64];
	int players;
	int slots;
}

/** A region or mode group with servers online. */
enum struct HopGroup
{
	char key[64];
	char name[64];
	int players;
	int servers;
}

bool g_bApi;
ConVar g_cvAdvertMinutes;
ConVar g_cvBroadcastHops;

void Globals_Init()
{
	g_cvAdvertMinutes = CreateConVar("titan_hop_advert_minutes", "10",
		"Minutes between chat adverts naming the busiest other Titan server with free slots (0 = off).",
		_, true, 0.0, true, 120.0);
	g_cvBroadcastHops = CreateConVar("titan_hop_broadcast", "1",
		"Tell everyone in chat when a player hops to another server (0 = off).",
		_, true, 0.0, true, 1.0);
}

bool Hop_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

/** Joinable from here: online, open, a free slot, and not this server. */
bool Hop_IsJoinable(const HopServer server)
{
	return server.online && !server.locked && !server.full && !server.here;
}

/** Titan+ (t), staff (a, b or root) or any website staff role: who titan-server/reserved.sp lets in on a kept slot. */
bool Hop_HasPlusSlot(int client)
{
	if ((GetUserFlagBits(client) & (ADMFLAG_RESERVATION | ADMFLAG_GENERIC | ADMFLAG_CUSTOM6 | ADMFLAG_ROOT)) != 0)
	{
		return true;
	}
	char role[16];
	return g_bApi && TitanAPI_GetString(client, "roles.siteRole", role, sizeof(role)) && !StrEqual(role, "user");
}

/** Joinable for this player: with only the kept slots left, the server refuses others once they have loaded (#4819). */
bool Hop_IsJoinableFor(int client, const HopServer server)
{
	return Hop_IsJoinable(server) && (!Slots_OnlyPlus(server.free, server.reserved) || Hop_HasPlusSlot(client));
}

/**
 * "[HK] MvM x1000 · Teien · 3/10", plus "(you're here)", "(full)", "(Titan+ only)" or
 * "(password)", for a menu row (titantf/titan#957). The tag is the website's
 * place or region code (Hop_RegionTag); the map loses its version tail
 * (Hop_ShortMap), the confirm panel keeps the full name.
 */
void Hop_RowText(const HopServer server, char[] out, int maxlen)
{
	char name[96], tag[24], map[64];
	strcopy(name, sizeof(name), server.name);
	Titan_Truncate(name, sizeof(name), HOP_ROW_NAME_CHARS);
	Hop_RegionTag(server, tag, sizeof(tag));
	if (!server.online)
	{
		Format(out, maxlen, "%s" ... FIT_NAME ... " (offline)", tag, name);
		return;
	}
	Hop_ShortMap(server.map, map, sizeof(map));
	Format(out, maxlen, "%s" ... FIT_NAME ... " · " ... FIT_NAME ... " · %d/%d", tag, name, map, server.players, server.slots);
	if (server.here)
	{
		StrCat(out, maxlen, " (you're here)");
	}
	else if (server.full)
	{
		StrCat(out, maxlen, " (full)");
	}
	else if (Slots_OnlyPlus(server.free, server.reserved))
	{
		StrCat(out, maxlen, " (Titan+ only)");
	}
	if (server.locked)
	{
		StrCat(out, maxlen, " (password)");
	}
}

/**
 * "[VA] " from the server's place code (where it runs), else "[US] " from its
 * region code (older API), "" when it has neither. Only the text: the region
 * code still drives the grouping and the nearest order.
 */
void Hop_RegionTag(const HopServer server, char[] out, int maxlen)
{
	if (server.place[0] != '\0')
	{
		Format(out, maxlen, "[%s] ", server.place);
	}
	else if (server.region[0] != '\0')
	{
		Format(out, maxlen, "[%s] ", server.region);
	}
	else
	{
		out[0] = '\0';
	}
}

/**
 * "Teien" from "Teien Rc6", "Orange Transport" from "Orange Transport Alpha3":
 * drops version words at the end (Hop_IsVersionWord) and keeps at least one word.
 */
void Hop_ShortMap(const char[] map, char[] out, int maxlen)
{
	strcopy(out, maxlen, map);
	TrimString(out);
	int space;
	while ((space = FindCharInString(out, ' ', true)) > 0 && Hop_IsVersionWord(out[space + 1]))
	{
		out[space] = '\0';
		TrimString(out);
	}
}

/**
 * A map version word: rc6, b12, v2d, a3 (letters, digits, one optional letter),
 * or alpha, beta, final, fix, hotfix, test with or without a number.
 */
static bool Hop_IsVersionWord(const char[] word)
{
	char letters[16];
	int i = 0;
	while (word[i] != '\0' && IsCharAlpha(word[i]) && i < sizeof(letters) - 1)
	{
		letters[i] = CharToLower(word[i]);
		i++;
	}
	letters[i] = '\0';
	int digits = 0;
	while (IsCharNumeric(word[i + digits]))
	{
		digits++;
	}
	int rest = i + digits;
	if (word[rest] != '\0' && !(IsCharAlpha(word[rest]) && word[rest + 1] == '\0' && digits > 0))
	{
		return false;
	}
	static const char named[][] = { "alpha", "beta", "final", "fix", "hotfix", "test" };
	for (int n = 0; n < sizeof(named); n++)
	{
		if (StrEqual(letters, named[n]))
		{
			return true;
		}
	}
	static const char prefixes[][] = { "rc", "b", "v", "a", "r", "u", "f", "t" };
	for (int n = 0; n < sizeof(prefixes); n++)
	{
		if (StrEqual(letters, prefixes[n]))
		{
			return digits > 0;
		}
	}
	return false;
}
