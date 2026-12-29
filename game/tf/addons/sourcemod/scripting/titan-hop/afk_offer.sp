// titan-hop: an AFK player on a quiet server is offered a busier Titan server
// (#181). TF2 cannot force a connect, so the player gets a panel: Join, Don't
// offer again, Stay here. It uses the keys 7, 8 and 0, because the panel opens by
// itself and 1 to 6 are weapon keys. It stays open while the player is AFK and for
// HOP_AFK_BACK_SECONDS after they come back. One offer per time AFK, never on an
// idle server (`titan_idle`), where being AFK is the point, and never to one.
// Off with the player setting `afkServerOffer` (!settings, website), or for the
// whole server with `titan_hop_afk_players -1`. Never to a player with Auto seed on
// (auto_seed.sp), who goes to a server that needs players instead.

/** Seconds between looks for AFK players to make an offer to. */
#define HOP_AFK_CHECK_SECONDS 60.0
/** Seconds the offer stays open once the player is back. */
#define HOP_AFK_BACK_SECONDS 15
#define HOP_AFK_SETTING "afkServerOffer"
#define HOP_AFK_KEY_JOIN 7
#define HOP_AFK_KEY_NEVER 8
#define HOP_AFK_KEY_STAY 10

static ConVar s_cvAfkPlayers;
static bool s_bOffered[MAXPLAYERS + 1];      // had the offer of this time AFK
static bool s_bOpen[MAXPLAYERS + 1];         // the panel is on their screen
static char s_sOfferId[MAXPLAYERS + 1][32];  // the server it names

void AfkOffer_Init()
{
	s_cvAfkPlayers = CreateConVar("titan_hop_afk_players", "3",
		"Offer an AFK player a busier Titan server when at most this many players here are not AFK (-1 = never).",
		_, true, -1.0, true, 32.0);
	LogMessage("titan-hop: AFK players on a quiet server are offered a busier one (#181)");
}

void AfkOffer_OnMapStart()
{
	CreateTimer(HOP_AFK_CHECK_SECONDS, Timer_AfkOffer, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

void AfkOffer_ResetClient(int client)
{
	s_bOffered[client] = false;
	s_bOpen[client] = false;
	s_sOfferId[client][0] = '\0';
}

/** <titan/afk>: the player went AFK or came back, one frame ago. */
void TitanAfk_OnChanged(int client, bool afk)
{
	AutoSeed_OnAfkChanged(client, afk);
	if (afk)
	{
		return; // the next look finds them
	}
	s_bOffered[client] = false;
	if (s_bOpen[client])
	{
		AfkOffer_Draw(client, HOP_AFK_BACK_SECONDS);
	}
}

static bool AfkOffer_IsServerQuiet(int &active)
{
	int afk;
	active = TitanAfk_Count(afk);
	ConVar idle = FindConVar("titan_idle");
	return afk > 0 && AfkOffer_IsQuiet(active, s_cvAfkPlayers.IntValue) && (idle == null || !idle.BoolValue);
}

/** AFK, no offer yet, no menu open that the panel would close, no Auto seed, and offers not turned off. */
static bool AfkOffer_Wants(int client)
{
	if (!Hop_IsHuman(client) || s_bOffered[client] || !TitanAfk_Is(client) || GetClientMenu(client) != MenuSource_None
		|| AutoSeed_IsOn(client))
	{
		return false;
	}
	int on = 1;
	return !g_bApi || !TitanAPI_GetSetting(client, HOP_AFK_SETTING, on) || on != 0;
}

public Action Timer_AfkOffer(Handle timer)
{
	int active;
	if (!AfkOffer_IsServerQuiet(active))
	{
		return Plugin_Continue;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (AfkOffer_Wants(client))
		{
			Cache_Request(HOP_WAITER_AFK);
			break;
		}
	}
	return Plugin_Continue;
}

/** cache.sp: the list for the offers is ready (or unusable). */
void AfkOffer_OnList(bool usable)
{
	int active;
	if (!usable || !AfkOffer_IsServerQuiet(active))
	{
		return;
	}
	HopServer server;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!AfkOffer_Wants(client) || !AfkOffer_Pick(client, active, server))
		{
			continue;
		}
		s_bOffered[client] = true;
		strcopy(s_sOfferId[client], sizeof(s_sOfferId[]), server.id);
		AfkOffer_Draw(client, MENU_TIME_FOREVER);
		LogMessage("titan-hop: AFK offer sent: %d active here, %d players on %s (#181)", active, server.players, server.name);
	}
}

/** The region of this server, "" when the list does not have it. */
static void AfkOffer_HereRegion(char[] out, int maxlen)
{
	out[0] = '\0';
	HopServer server;
	for (int i = 0; i < g_Servers.Length; i++)
	{
		g_Servers.GetArray(i, server, sizeof(server));
		if (server.here)
		{
			strcopy(out, maxlen, server.region);
			return;
		}
	}
}

/**
 * The busier server nearest to the player. The list is in the website's order (most
 * players first inside a region), so the first of the nearest region wins. A region
 * that is not near the player is offered only when they already play in it.
 */
static bool AfkOffer_Pick(int client, int active, HopServer best)
{
	char here[16];
	AfkOffer_HereRegion(here, sizeof(here));
	int bestAt = -1, bestRank = HOP_NEAR_OTHER + 1;
	HopServer server;
	for (int i = 0; i < g_Servers.Length; i++)
	{
		g_Servers.GetArray(i, server, sizeof(server));
		if (!Hop_IsJoinableFor(client, server) || !AfkOffer_IsBusier(server.players, active)
			|| StrContains(server.name, "Idle", false) != -1)
		{
			continue;
		}
		int rank = Nearest_Rank(client, server.region);
		if (rank < bestRank && (rank < HOP_NEAR_OTHER || StrEqual(server.region, here)))
		{
			bestRank = rank;
			bestAt = i;
		}
	}
	if (bestAt == -1)
	{
		return false;
	}
	g_Servers.GetArray(bestAt, best, sizeof(best));
	return true;
}

static void AfkOffer_Draw(int client, int seconds)
{
	HopServer server;
	if (!Cache_FindServer(s_sOfferId[client], server))
	{
		return;
	}
	char line[160], tag[24], map[64];
	Hop_RegionTag(server, tag, sizeof(tag));
	Hop_ShortMap(server.map, map, sizeof(map));
	Panel panel = new Panel();
	Titan_PanelTitle(panel, "It is quiet here. Join a busier server?");
	Format(line, sizeof(line), "%s%s", tag, server.name);
	panel.DrawText(line);
	Format(line, sizeof(line), "%s, %d/%d players", map, server.players, server.slots);
	panel.DrawText(line);
	panel.DrawText(" ");
	panel.CurrentKey = HOP_AFK_KEY_JOIN;
	panel.DrawItem("Join");
	panel.CurrentKey = HOP_AFK_KEY_NEVER;
	panel.DrawItem("Don't offer again");
	panel.CurrentKey = HOP_AFK_KEY_STAY;
	panel.DrawItem("Stay here");
	bool sent = panel.Send(client, Menu_AfkOfferHandler, seconds);
	s_bOpen[client] = sent; // after Send: drawing it again first ends the panel that was open
	delete panel;
}

public int Menu_AfkOfferHandler(Menu menu, MenuAction action, int client, int key)
{
	if (client < 1 || client > MaxClients || (action != MenuAction_Select && action != MenuAction_Cancel))
	{
		return 0;
	}
	s_bOpen[client] = false;
	if (action == MenuAction_Cancel || !Hop_IsHuman(client))
	{
		return 0;
	}
	if (key == HOP_AFK_KEY_NEVER)
	{
		if (g_bApi)
		{
			TitanAPI_SetSetting(client, HOP_AFK_SETTING, 0);
		}
		Titan_PrintToChat(client, "No more server offers while you are AFK. Turn them on again with !settings.");
		return 0;
	}
	if (key != HOP_AFK_KEY_JOIN)
	{
		return 0;
	}
	HopServer server;
	if (!Cache_FindServer(s_sOfferId[client], server) || !Hop_IsJoinableFor(client, server))
	{
		Titan_PrintToChat(client, "That server has no free slot any more. Here are the others.");
		FakeClientCommand(client, "sm_hop");
		return 0;
	}
	Join_ConnectTo(client, server.name, server.address);
	return 0;
}
