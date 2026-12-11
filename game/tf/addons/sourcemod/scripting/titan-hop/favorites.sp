// titan-hop: the player's favourite servers (website favourites, `GET
// /players/:steamId64/favorite-servers`). They are private account data, so
// the API only answers servers that may read private player data (official
// trust or the `value` capability, bootstrap section `server`); elsewhere the
// Favourites entry is left out of the menu. Cached per player for 60 s.

#define HOP_FAVORITES_CACHE_SECONDS 60
/** The website keeps at most this many favourites (MAX_FAVORITE_SERVERS). */
#define HOP_FAVORITES_MAX 50

/** Favourite server ids of each player as ";id;id;" (newest first). */
static char s_sFavorites[MAXPLAYERS + 1][1400];
static int s_iFavoritesAt[MAXPLAYERS + 1];

void Favorites_ResetClient(int client)
{
	s_sFavorites[client][0] = '\0';
	s_iFavoritesAt[client] = 0;
}

/** This server may read favourites (the API's private-read rule). */
bool Favorites_Allowed()
{
	if (!g_bApi)
	{
		return false;
	}
	char trust[32];
	if (TitanAPI_GetServerString("server.trust", trust, sizeof(trust)) && StrEqual(trust, "official"))
	{
		return true;
	}
	JSONArray capabilities = view_as<JSONArray>(TitanAPI_GetServerJSON("server.capabilities"));
	bool value = false;
	char capability[32];
	for (int i = 0; capabilities != null && i < capabilities.Length && !value; i++)
	{
		value = capabilities.GetString(i, capability, sizeof(capability)) && StrEqual(capability, "value");
	}
	delete capabilities;
	return value;
}

/** Load the player's favourites (cached), then show them. */
void Favorites_Open(int client)
{
	if (s_iFavoritesAt[client] > 0 && GetTime() - s_iFavoritesAt[client] < HOP_FAVORITES_CACHE_SECONDS)
	{
		Menu_ShowFavorites(client);
		return;
	}
	char steamId[32];
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Titan_PrintToChat(client, "Your favourites are not available right now. Try again in a moment.");
		Menu_ShowTop(client);
		return;
	}
	char path[96];
	Format(path, sizeof(path), "/players/%s/favorite-servers", steamId);
	TitanAPI_Get(path, null, Favorites_OnList, GetClientUserId(client));
}

public void Favorites_OnList(int httpStatus, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (!Hop_IsHuman(client))
	{
		return;
	}
	JSONArray ids = null;
	if (httpStatus == 200 && body != null && view_as<JSONObject>(body).HasKey("serverIds"))
	{
		ids = view_as<JSONArray>(view_as<JSONObject>(body).Get("serverIds"));
	}
	if (ids == null)
	{
		Titan_PrintToChat(client, "Your favourites are not available right now. Try again in a moment.");
		Menu_ShowTop(client);
		return;
	}
	strcopy(s_sFavorites[client], sizeof(s_sFavorites[]), ";");
	char id[32];
	for (int i = 0; i < ids.Length; i++)
	{
		if (ids.GetString(i, id, sizeof(id)))
		{
			StrCat(s_sFavorites[client], sizeof(s_sFavorites[]), id);
			StrCat(s_sFavorites[client], sizeof(s_sFavorites[]), ";");
		}
	}
	delete ids;
	s_iFavoritesAt[client] = GetTime();
	Menu_ShowFavorites(client);
}

/** The player's favourite server ids, newest first; returns how many. */
int Favorites_List(int client, char[][] ids, int max, int idLen)
{
	char parts[HOP_FAVORITES_MAX + 2][32];
	int partCount = ExplodeString(s_sFavorites[client], ";", parts, sizeof(parts), sizeof(parts[]));
	int count = 0;
	for (int i = 0; i < partCount && count < max; i++)
	{
		if (parts[i][0] != '\0')
		{
			strcopy(ids[count], idLen, parts[i]);
			count++;
		}
	}
	return count;
}
