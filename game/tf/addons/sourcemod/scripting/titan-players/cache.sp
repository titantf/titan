// titan-players: values cached from the snapshot on load / section update.

void Cache_Reset(int client)
{
	PlayerCache empty;
	empty.level = 1;
	g_Player[client] = empty;
}

static int Cache_Int(int client, const char[] path, int fallback = 0)
{
	int value;
	return TitanAPI_GetInt(client, path, value) ? value : fallback;
}

static bool Cache_Bool(int client, const char[] path)
{
	bool value;
	return TitanAPI_GetBool(client, path, value) && value;
}

static float Cache_Float(int client, const char[] path)
{
	float value;
	return TitanAPI_GetFloat(client, path, value) ? value : 0.0;
}

void Cache_Load(int client)
{
	if (!g_bApi || !Players_IsHuman(client))
	{
		return;
	}
	PlayerCache c;
	c.loaded = true;
	c.level = Cache_Int(client, "profile.level", 1);
	c.levelProgress = Cache_Float(client, "profile.levelProgress");
	c.score = Cache_Int(client, "profile.score");
	c.rebirths = Cache_Int(client, "profile.rebirth.count");
	c.spentXp = Cache_Int(client, "profile.rebirth.spentXp");
	c.season = TitanLevel_ReadSeason(client);
	c.rankGlobal = Cache_Int(client, "social.rank.global");
	c.rankNational = Cache_Int(client, "social.rank.national");
	c.rankGlobalTotal = Cache_Int(client, "social.rank.globalTotal");
	c.rankNationalTotal = Cache_Int(client, "social.rank.nationalTotal");
	c.unread = Cache_Int(client, "social.unreadNotifications");
	c.weeklyHours = Cache_Float(client, "social.weeklyHours");
	c.weekly10 = Cache_Bool(client, "social.weeklyRewards.h10");
	c.weekly25 = Cache_Bool(client, "social.weeklyRewards.h25");
	c.weekly50 = Cache_Bool(client, "social.weeklyRewards.h50");
	c.discordInvited = Cache_Bool(client, "social.discordInvited");
	c.plus = Cache_Bool(client, "profile.plus.active");
	c.showAds = Cache_Bool(client, "profile.showAds");
	TitanAPI_GetString(client, "wallet.credits", c.credits, sizeof(c.credits));
	c.gems = Cache_Int(client, "wallet.gems");
	c.lucky = Cache_Int(client, "wallet.luckycoins");
	c.kills = Cache_Int(client, "stats.kills");
	c.assists = Cache_Int(client, "stats.assists");
	c.deaths = Cache_Int(client, "stats.deaths");
	c.roundsWon = Cache_Int(client, "stats.roundsWon");
	c.robotKills = Cache_Int(client, "stats.robotKills");
	c.robotAssists = Cache_Int(client, "stats.robotAssists");
	c.robotDeaths = Cache_Int(client, "stats.robotDeaths");
	if (!TitanAPI_GetString(client, "social.rank.country", c.country, sizeof(c.country)) || c.country[0] == '\0')
	{
		TitanAPI_GetString(client, "profile.country", c.country, sizeof(c.country));
	}
	TitanAPI_GetString(client, "profile.userId", c.userId, sizeof(c.userId));
	g_Player[client] = c;
}

/** Live read of an int/bool game setting (menus only). */
int Setting_Get(int client, const char[] key, int fallback)
{
	int value;
	return g_bApi && TitanAPI_GetSetting(client, key, value) ? value : fallback;
}

void Setting_Set(int client, const char[] key, int value)
{
	if (g_bApi)
	{
		TitanAPI_SetSetting(client, key, value);
	}
}
