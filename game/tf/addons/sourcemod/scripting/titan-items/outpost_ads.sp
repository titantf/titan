// titan-items: Titan+ trade ads (#1372). Every few minutes one Titan+ player on
// the server has one of their open Outpost listings read out in chat:
//
//   <name> has <items>, wants <items>. Type !trade to see it.
//
// titan_items_ad_gap keeps the ads of a server apart, titan_items_ad_player_gap
// those of one player; the player who waited longest goes first. The "Trade Ads"
// setting turns both off for a player: seeing ads and having theirs posted. The
// last ad is what `!trade` opens (outpost_details.sp).

#define OUTPOST_AD_TICK 30.0
/** After the plugin loads: time for players to join. */
#define OUTPOST_AD_FIRST 120
/** The next look at a player who has nothing listed. */
#define OUTPOST_AD_NOTHING 600
/** The next try after the website did not answer. */
#define OUTPOST_AD_RETRY 120
/** An answer that takes longer is not waited for. */
#define OUTPOST_AD_ANSWER 60
/** Listings of one player the ads take turns through. */
#define OUTPOST_AD_LISTINGS "10"
/** Has text of an ad; with wants, the words and the colours it leaves room for a name. */
#define OUTPOST_AD_WIDTH "48"
#define OUTPOST_AD_HAS_BYTES 60
#define OUTPOST_AD_WANTS_BYTES 36
#define OUTPOST_AD_NAME_BYTES 48

static ConVar g_cvAdGap;
static ConVar g_cvAdPlayerGap;
/** SteamID64 -> when that player's listings may be posted again. */
static StringMap g_hAdNext;
static int g_iServerAdNext;
static int g_iAdAskedAt;
static char g_sLastAd[OUTPOST_REF_LEN];

void OutpostAds_Init()
{
	g_cvAdGap = CreateConVar("titan_items_ad_gap", "300", "Seconds between two trade ads of Titan+ players in chat (0 = no trade ads).", _, true, 0.0, true, 86400.0);
	g_cvAdPlayerGap = CreateConVar("titan_items_ad_player_gap", "1800", "Seconds between two trade ads of the same player.", _, true, 60.0, true, 86400.0);
	g_hAdNext = new StringMap();
	g_iServerAdNext = GetTime() + OUTPOST_AD_FIRST;
	CreateTimer(OUTPOST_AD_TICK, Timer_OutpostAds, _, TIMER_REPEAT);
}

/** Forgets the players whose wait is over. */
void OutpostAds_OnMapStart()
{
	int now = GetTime();
	StringMapSnapshot players = g_hAdNext.Snapshot();
	char steamId[24];
	for (int i = 0; i < players.Length; i++)
	{
		int next;
		players.GetKey(i, steamId, sizeof(steamId));
		if (g_hAdNext.GetValue(steamId, next) && next <= now)
		{
			g_hAdNext.Remove(steamId);
		}
	}
	delete players;
}

/** "tf2/<id>" of the last ad in this server's chat; false before the first. */
bool OutpostAds_Last(char[] out, int maxlen)
{
	strcopy(out, maxlen, g_sLastAd);
	return g_sLastAd[0] != '\0';
}

static bool OutpostAds_Wanted(int client)
{
	int on;
	return !(g_bApi && TitanAPI_GetSetting(client, "tradeAds", on) && on == 0);
}

/** A Titan+ player whose listings may be posted: loaded, not gagged, setting on. */
static bool OutpostAds_CanPost(int client)
{
	bool plus;
	return Items_IsHuman(client)
		&& TitanAPI_IsPlayerLoaded(client)
		&& TitanAPI_GetBool(client, "profile.plus.active", plus) && plus
		&& OutpostAds_Wanted(client)
		&& !(GetFeatureStatus(FeatureType_Native, "BaseComm_IsClientGagged") == FeatureStatus_Available
			&& BaseComm_IsClientGagged(client));
}

public Action Timer_OutpostAds(Handle timer)
{
	int now = GetTime();
	if (!g_bApi || g_cvAdGap.IntValue <= 0 || now < g_iServerAdNext || !TitanAPI_IsOnline()
		|| now - g_iAdAskedAt < OUTPOST_AD_ANSWER)
	{
		return Plugin_Continue;
	}
	int humans, chosen, longest;
	char steamId[24], chosenId[24];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Items_IsHuman(client))
		{
			continue;
		}
		humans++;
		if (!OutpostAds_CanPost(client) || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
		{
			continue;
		}
		int next;
		if (!g_hAdNext.GetValue(steamId, next))
		{
			next = 0;
		}
		if (next <= now && (chosen == 0 || next < longest))
		{
			chosen = client;
			longest = next;
			strcopy(chosenId, sizeof(chosenId), steamId);
		}
	}
	if (chosen == 0 || humans < 2) // nobody else would read it
	{
		return Plugin_Continue;
	}
	g_iAdAskedAt = now;
	StringMap query = new StringMap();
	query.SetString("trader", chosenId);
	query.SetString("limit", OUTPOST_AD_LISTINGS);
	query.SetString("width", OUTPOST_AD_WIDTH);
	TitanAPI_Get("/outpost", query, OutpostAds_OnListings, GetClientUserId(chosen));
	delete query;
	return Plugin_Continue;
}

public void OutpostAds_OnListings(int status, JSON body, const char[] error, any userid)
{
	g_iAdAskedAt = 0;
	int now = GetTime();
	int client = GetClientOfUserId(userid);
	char steamId[24];
	// The player may have left, been gagged or turned ads off since; a late
	// answer may find that another ad was posted.
	if (client == 0 || now < g_iServerAdNext || !g_bApi || !OutpostAds_CanPost(client) || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		return;
	}
	if (status != 200 || body == null)
	{
		g_iServerAdNext = now + OUTPOST_AD_RETRY;
		return;
	}
	JSONArray rows = view_as<JSONArray>(view_as<JSONObject>(body).Get("items"));
	int count = rows == null ? 0 : rows.Length;
	if (count == 0)
	{
		delete rows;
		g_hAdNext.SetValue(steamId, now + OUTPOST_AD_NOTHING);
		return;
	}
	int gap = g_cvAdPlayerGap.IntValue;
	// The next ad of this player is at least one gap later: another listing's turn.
	JSONObject listing = view_as<JSONObject>(rows.Get((now / gap) % count));
	OutpostAds_Post(client, listing);
	delete listing;
	delete rows;
	g_hAdNext.SetValue(steamId, now + gap);
	g_iServerAdNext = now + g_cvAdGap.IntValue;
}

static void OutpostAds_Post(int client, JSONObject listing)
{
	Outpost_Ref(listing, g_sLastAd, sizeof(g_sLastAd));
	char has[OUTPOST_TEXT_LEN], wants[OUTPOST_TEXT_LEN], ad[TITAN_CHAT_LINE_BYTES];
	listing.GetString("has", has, sizeof(has));
	listing.GetString("wants", wants, sizeof(wants));
	Outpost_Clean(has, sizeof(has), OUTPOST_AD_HAS_BYTES);
	Outpost_Clean(wants, sizeof(wants), OUTPOST_AD_WANTS_BYTES);
	Format(ad, sizeof(ad), " has %s%s%s, wants %s%s%s. Type %s!trade%s to see it.",
		C_GREEN2, has, C_WHITE, C_BLUE, wants, C_WHITE, C_GREEN2, C_WHITE);

	char line[TITAN_CHAT_LINE_BYTES + TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, line, TITAN_CHAT_NAME_BYTES);
	if (strlen(line) + strlen(ad) >= TITAN_CHAT_LINE_BYTES)
	{
		// A gradient name would push the command out of the line: the plain one.
		char name[MAX_NAME_LENGTH];
		Titan_CleanClientName(client, name, sizeof(name));
		Outpost_Clean(name, sizeof(name), OUTPOST_AD_NAME_BYTES);
		Format(line, sizeof(line), "%s%s%s", C_TITANGREY, name, C_WHITE);
	}
	StrCat(line, sizeof(line), ad);
	for (int viewer = 1; viewer <= MaxClients; viewer++)
	{
		if (Items_IsHuman(viewer) && OutpostAds_Wanted(viewer))
		{
			Titan_PrintLine(viewer, "\x01", line);
		}
	}
}
