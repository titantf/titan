// titan-chat: per-player values cached from the snapshot (TitanAPI_OnPlayerLoaded /
// OnPlayerSectionUpdated). Formatting a chat line never calls a titan-api getter.
//
// Cross-domain snapshot paths read here (§12): profile.*, social.*, wallet.*,
// stats.*, dodgeball.*, inventory.perks.spoiler, plus.customTitle(Color),
// profile.plus.active and the loadout slots `chatdye`, `namedye`, `nametag`,
// `nametagpost` (nametags.sp) and the text items `prefixdivider`, `deadtag`,
// `spectatortag`, the messages (item-messages.sp) and the chat bubbles
// (bubbles.sp).

void Cache_Reset(int client)
{
	ChatCache empty;
	empty.prefix = CHAT_PREFIX_LEVEL_TIER;
	empty.globalChat = true;
	empty.tips = true;
	empty.botChat = true;
	empty.bubbles = true;
	g_Cache[client] = empty;
}

static int Cache_Int(int client, const char[] path, int fallback = 0)
{
	int value;
	return TitanAPI_GetInt(client, path, value) ? value : fallback;
}

static bool Cache_Bool(int client, const char[] path, bool fallback = false)
{
	bool value;
	return TitanAPI_GetBool(client, path, value) ? value : fallback;
}

static bool Cache_Setting(int client, const char[] key, bool fallback)
{
	int value;
	return TitanAPI_GetSetting(client, key, value) ? value != 0 : fallback;
}

/** Hex colour or "" (dyes are item functions; never trusted as format text). */
static void Cache_Hex(int client, const char[] path, char[] out, int maxlen)
{
	out[0] = '\0';
	char value[32];
	if (TitanAPI_GetString(client, path, value, sizeof(value)) && strlen(value) == 6 && Titan_IsValidHex(value))
	{
		strcopy(out, maxlen, value);
	}
}

/** Effective chat prefix: `chatPrefix` setting ("-1".."25"), else legacy `levelTiers`. */
int Cache_ReadPrefix(int client)
{
	char value[8];
	if (TitanAPI_GetSettingString(client, "chatPrefix", value, sizeof(value)) && value[0] != '\0')
	{
		int prefix = StringToInt(value);
		if (prefix >= CHAT_PREFIX_OFF && prefix <= CHAT_PREFIX_MAX)
		{
			return prefix;
		}
	}
	int tiers;
	if (TitanAPI_GetSetting(client, "levelTiers", tiers) && tiers >= 0 && tiers <= CHAT_PREFIX_MAX)
	{
		return tiers;
	}
	return CHAT_PREFIX_LEVEL_TIER;
}

void Cache_Load(int client)
{
	if (!g_bApi || !Chat_IsHuman(client))
	{
		return;
	}
	ChatCache c;
	c.loaded = true;
	c.level = Cache_Int(client, "profile.level", 1);
	c.score = Cache_Int(client, "profile.score");
	c.rankGlobal = Cache_Int(client, "social.rank.global");
	c.rankNational = Cache_Int(client, "social.rank.national");
	c.credits = Cache_Int(client, "wallet.credits");
	c.gems = Cache_Int(client, "wallet.gems");
	c.kills = Cache_Int(client, "stats.kills");
	c.assists = Cache_Int(client, "stats.assists");
	c.deaths = Cache_Int(client, "stats.deaths");
	c.roundsWon = Cache_Int(client, "stats.roundsWon");
	c.robotKills = Cache_Int(client, "stats.robotKills");
	c.robotAssists = Cache_Int(client, "stats.robotAssists");
	c.robotDeaths = Cache_Int(client, "stats.robotDeaths");
	c.dodgeballSr = Cache_Int(client, "dodgeball.sr");
	c.dodgeballSpeed = Cache_Int(client, "dodgeball.topSpeed");
	c.spoiler = Cache_Bool(client, "inventory.perks.spoiler") || Cache_Int(client, "inventory.perks.spoiler") > 0;
	c.plus = Cache_Bool(client, "profile.plus.active");
	c.birthday = Cache_Bool(client, "profile.birthday");
	// The title held right now (a title of the day or a region owner title): server text, still never trusted as format text.
	if (TitanAPI_GetString(client, "profile.title.name", c.titleTag, sizeof(c.titleTag)) && c.titleTag[0] != '\0')
	{
		Chat_StripColorBytes(c.titleTag);
		Cache_Hex(client, "profile.title.color", c.titleColor, sizeof(c.titleColor));
	}

	if (!TitanAPI_GetString(client, "social.rank.country", c.country, sizeof(c.country)) || c.country[0] == '\0')
	{
		TitanAPI_GetString(client, "profile.country", c.country, sizeof(c.country));
	}
	TitanAPI_GetString(client, "social.creator.youtube", c.youtube, sizeof(c.youtube));
	TitanAPI_GetString(client, "social.creator.twitch", c.twitch, sizeof(c.twitch));

	Cache_Hex(client, "loadout.slots.chatdye.function", c.chatDye, sizeof(c.chatDye));
	char dyes[32];
	if (TitanAPI_GetString(client, "loadout.slots.namedye.function", dyes, sizeof(dyes)))
	{
		char parts[2][16];
		if (ExplodeString(dyes, ",", parts, sizeof(parts), sizeof(parts[])) == 2
			&& strlen(parts[0]) == 6 && Titan_IsValidHex(parts[0])
			&& strlen(parts[1]) == 6 && Titan_IsValidHex(parts[1]))
		{
			strcopy(c.nameDyeRed, sizeof(c.nameDyeRed), parts[0]);
			strcopy(c.nameDyeBlu, sizeof(c.nameDyeBlu), parts[1]);
		}
	}
	NameTags_Load(client, c);
	if (TitanAPI_GetString(client, "plus.customTitle", c.customTag, sizeof(c.customTag)))
	{
		Chat_StripColorBytes(c.customTag);
		char color[16];
		if (TitanAPI_GetString(client, "plus.customTitleColor", color, sizeof(color))
			&& (strlen(color) == 6 || strlen(color) == 8) && Titan_IsValidHex(color))
		{
			strcopy(c.customTagColor, sizeof(c.customTagColor), color);
		}
	}

	TitanFx_Read(client, TITAN_FX_SLOT_PREFIXDIVIDER, TITAN_FX_DIVIDER_MAX, true, c.dividerColor, sizeof(c.dividerColor),
		c.divider, sizeof(c.divider));
	TitanFx_Read(client, TITAN_FX_SLOT_DEADTAG, TITAN_FX_TAG_MAX, false, c.deadTagColor, sizeof(c.deadTagColor),
		c.deadTag, sizeof(c.deadTag));
	TitanFx_Read(client, TITAN_FX_SLOT_SPECTATORTAG, TITAN_FX_TAG_MAX, false, c.specTagColor, sizeof(c.specTagColor),
		c.specTag, sizeof(c.specTag));

	g_Cache[client] = c;
	Cache_RefreshSettings(client);
	ItemMessages_OnCache(client);
	Bubbles_OnCache(client);
}

/**
 * Re-read the chat settings (one StringMap lookup each). Called before a line
 * is formatted or delivered, so a change made by titan-players' !settings menu
 * (TitanAPI_SetSetting patches titan-api's local copy at once) applies without
 * waiting for the next section refresh.
 */
void Cache_RefreshSettings(int client)
{
	if (!g_bApi || !g_Cache[client].loaded)
	{
		return;
	}
	g_Cache[client].prefix = Cache_ReadPrefix(client);
	g_Cache[client].shortPrefix = Cache_Setting(client, "shortChatPrefix", false);
	g_Cache[client].globalChat = Cache_Setting(client, "globalChat", true);
	g_Cache[client].hideChat = Cache_Setting(client, "hideChat", false);
	g_Cache[client].tips = Cache_Setting(client, "tips", true);
	g_Cache[client].botChat = Cache_Setting(client, "botChat", true);
	g_Cache[client].bubbles = Cache_Setting(client, "chatBubbles", true);
}

/** Every connected human's settings (before a broadcast). */
void Cache_RefreshAllSettings()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Chat_IsHuman(client))
		{
			Cache_RefreshSettings(client);
		}
	}
}

/** Server data from the bootstrap (`sponsor.steamId`, server-admin). */
void Cache_LoadServer()
{
	g_sSponsorSteamId[0] = '\0';
	if (g_bApi)
	{
		TitanAPI_GetServerString("sponsor.steamId", g_sSponsorSteamId, sizeof(g_sSponsorSteamId));
	}
}

bool Cache_IsSponsor(int client)
{
	if (g_sSponsorSteamId[0] == '\0')
	{
		return false;
	}
	char steamId[24];
	return GetClientAuthId(client, AuthId_SteamID64, steamId, sizeof(steamId)) && StrEqual(steamId, g_sSponsorSteamId);
}
