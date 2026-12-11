// titan-hop: shared state, cvars and the row types of the hop list.

/** Refresh the shared list at most this often (contract HOP_REFRESH_SECONDS). */
#define HOP_REFRESH_SECONDS 15
/** After a failed refresh, keep showing a list at most this old (seconds). */
#define HOP_STALE_SECONDS 300
/** Characters of a server name shown in a menu row. */
#define HOP_ROW_NAME_CHARS 30
/** Rows of the Recommended page (one menu page). */
#define HOP_RECOMMENDED_MAX 7

/** One server of `GET /servers/hop` (text already sanitised). */
enum struct HopServer
{
	char id[32];
	char name[96];
	char address[64];
	char map[64];
	char region[16];
	char regionName[64];
	/** Mode titles joined as ";a;b;" (titles never contain ';', see Cache_Clean). */
	char modes[256];
	int players;
	int bots;
	int slots;
	int free;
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

void Globals_Init()
{
	g_cvAdvertMinutes = CreateConVar("titan_hop_advert_minutes", "10",
		"Minutes between chat adverts naming the busiest other Titan server with free slots (0 = off).",
		_, true, 0.0, true, 120.0);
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

/** "Name - Map (12/24)" plus the full / locked / here mark, for a menu row. */
void Hop_RowText(const HopServer server, char[] out, int maxlen)
{
	char name[96];
	strcopy(name, sizeof(name), server.name);
	Titan_Truncate(name, sizeof(name), HOP_ROW_NAME_CHARS);
	if (!server.online)
	{
		Format(out, maxlen, "%s [OFFLINE]", name);
		return;
	}
	Format(out, maxlen, "%s - %s (%d/%d)", name, server.map, server.players, server.slots);
	if (server.here)
	{
		StrCat(out, maxlen, " [YOU ARE HERE]");
	}
	else if (server.full)
	{
		StrCat(out, maxlen, " [FULL]");
	}
	if (server.locked)
	{
		StrCat(out, maxlen, " [LOCKED]");
	}
}
