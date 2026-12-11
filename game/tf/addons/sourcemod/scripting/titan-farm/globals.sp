// titan-farm: shared state. The seed bag of the last farm the server sent is
// kept per player for the seed picker; it is only a menu, every choice is
// checked again by the server.

#define FARM_CROPS 6
#define FARM_ID_LEN 16
#define FARM_NAME_LEN 48
#define FARM_NOTICE_SEED_FOUND "farm.seedFound"

bool g_bApi;

bool g_Pending[MAXPLAYERS + 1];
int g_SeedCount[MAXPLAYERS + 1][FARM_CROPS];
char g_SeedId[MAXPLAYERS + 1][FARM_CROPS][FARM_ID_LEN];
char g_SeedName[MAXPLAYERS + 1][FARM_CROPS][FARM_NAME_LEN];

void Farm_ResetClient(int client)
{
	g_Pending[client] = false;
	for (int i = 0; i < FARM_CROPS; i++)
	{
		g_SeedCount[client][i] = 0;
		g_SeedId[client][i][0] = '\0';
		g_SeedName[client][i][0] = '\0';
	}
}

bool Farm_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

void Farm_Unavailable(int client)
{
	Titan_PrintToChat(client, "The farm is unavailable right now. Please try again later.");
}

/** Keep the seed bag of a farm state for the seed picker. */
void Farm_StoreSeeds(int client, JSONObject state)
{
	JSONArray seeds = view_as<JSONArray>(state.Get("seeds"));
	if (seeds == null)
	{
		return;
	}
	for (int i = 0; i < FARM_CROPS; i++)
	{
		g_SeedCount[client][i] = 0;
		g_SeedId[client][i][0] = '\0';
		g_SeedName[client][i][0] = '\0';
		if (i >= seeds.Length)
		{
			continue;
		}
		JSONObject seed = view_as<JSONObject>(seeds.Get(i));
		g_SeedCount[client][i] = seed.GetInt("count");
		seed.GetString("id", g_SeedId[client][i], FARM_ID_LEN);
		seed.GetString("name", g_SeedName[client][i], FARM_NAME_LEN);
		TitanAPI_SanitizeRemoteText(g_SeedName[client][i], FARM_NAME_LEN);
		delete seed;
	}
	delete seeds;
}
