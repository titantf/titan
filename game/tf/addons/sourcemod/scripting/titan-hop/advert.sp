// titan-hop: the periodic chat advert. Every `titan_hop_advert_minutes`
// (default 10, 0 = off) one line names the busiest other Titan server with
// free slots and says "type !hop". The website picks it (`advert` of
// `GET /servers/hop`); the plugin checks it again so a full, locked, offline
// or empty server, or this server, is never advertised. Players with Tips off do not get it (#4501).

static Handle s_hAdvertTimer;

void Advert_Init()
{
	g_cvAdvertMinutes.AddChangeHook(Advert_OnCvarChanged);
}

void Advert_OnMapStart()
{
	// The previous map's timer was closed with the map (TIMER_FLAG_NO_MAPCHANGE).
	s_hAdvertTimer = null;
	Advert_Schedule();
}

public void Advert_OnCvarChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	Advert_Schedule();
}

static void Advert_Schedule()
{
	delete s_hAdvertTimer;
	int minutes = g_cvAdvertMinutes.IntValue;
	if (minutes > 0)
	{
		s_hAdvertTimer = CreateTimer(minutes * 60.0, Timer_Advert, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_Advert(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Hop_IsHuman(client))
		{
			Cache_Request(0);
			break;
		}
	}
	return Plugin_Continue;
}

/** cache.sp: the list for the advert is ready (or unusable). */
void Advert_OnList(bool usable)
{
	HopServer server;
	if (!usable || g_sAdvertId[0] == '\0' || !Cache_FindServer(g_sAdvertId, server)
		|| !Hop_IsJoinable(server) || server.players <= 0)
	{
		return;
	}
	int open = Slots_Open(server.free, server.reserved); // everyone reads the line
	if (open == 0)
	{
		return;
	}
	char tag[24], map[64];
	Hop_RegionTag(server, tag, sizeof(tag));
	Hop_ShortMap(server.map, map, sizeof(map));
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Hop_IsHuman(client) || !Advert_WantsTips(client))
		{
			continue;
		}
		Titan_PrintPlain(client, "%s%s%s%s has %d %s on %s with %d free %s. Type %s!hop%s to join.",
			TITAN_COLOR_GOLD, tag, server.name, TITAN_COLOR_DEFAULT,
			server.players, server.players == 1 ? "player" : "players", map,
			open, open == 1 ? "slot" : "slots",
			TITAN_COLOR_TAG, TITAN_COLOR_DEFAULT);
	}
}

/** Tips in !settings, on until the player turns it off. */
static bool Advert_WantsTips(int client)
{
	int on;
	return !g_bApi || !TitanAPI_GetSetting(client, "tips", on) || on != 0;
}
