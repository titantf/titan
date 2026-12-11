// titan-chat: name and prefix formatting (legacy titan/chat/stock.sp:
// FormatChatRank, FormatDodgeballSkillRating, FormatName, FormatNameDye,
// FormatChatSymbol). Names are inserted with %N / %s, never as a format.

static const char g_sTierColors[][] = { "B0C3D9", "5E98D9", "4B69FF", "8847FF", "D32CE6", "EB4B4B" };

/** Name in its team / name-dye colour (sponsor pink overrides). */
void Format_NameDye(int client, char[] out, int maxlen)
{
	int team = GetClientTeam(client);
	if (Cache_IsSponsor(client))
	{
		Format(out, maxlen, "%s%N%s", C_SPONSOR, client, C_WHITE);
		return;
	}
	if (g_Cache[client].nameDyeRed[0] != '\0' && (team == 2 || team == 3))
	{
		Format(out, maxlen, "\x07%s%N%s", team == 2 ? g_Cache[client].nameDyeRed : g_Cache[client].nameDyeBlu, client, C_WHITE);
		return;
	}
	if (team == 2)
	{
		Format(out, maxlen, "%s%N%s", C_TEAM_RED, client, C_WHITE);
	}
	else if (team == 3)
	{
		Format(out, maxlen, "%s%N%s", C_TEAM_BLU, client, C_WHITE);
	}
	else
	{
		Format(out, maxlen, "%s%N%s", C_WHITE, client, C_WHITE);
	}
}

/** Admin-flag symbols and the Titan+ custom title in front of the name. */
static void Format_Symbols(int client, char[] out, int maxlen)
{
	out[0] = '\0';
	if (!CheckCommandAccess(client, "root_admin", ADMFLAG_ROOT, false))
	{
		if (CheckCommandAccess(client, "custom4_admin", ADMFLAG_CUSTOM4, false))
		{
			StrCat(out, maxlen, "\x07EF4293❤");
		}
		if (CheckCommandAccess(client, "custom5_admin", ADMFLAG_CUSTOM5, false))
		{
			StrCat(out, maxlen, "\x0770B04A❤");
		}
		if (CheckCommandAccess(client, "custom2_admin", ADMFLAG_CUSTOM2, false))
		{
			StrCat(out, maxlen, "\x07EB2B2B☆");
		}
		if (CheckCommandAccess(client, "custom3_admin", ADMFLAG_CUSTOM3, false))
		{
			StrCat(out, maxlen, "\x074169E1☆");
		}
	}
	if (g_Cache[client].customTag[0] != '\0')
	{
		if (g_Cache[client].customTagColor[0] == '\0')
		{
			Format(out, maxlen, "%s%s%s ", out, C_WHITE, g_Cache[client].customTag);
		}
		else
		{
			Format(out, maxlen, "%s%s%s%s ", out, strlen(g_Cache[client].customTagColor) == 6 ? "\x07" : "\x08",
				g_Cache[client].customTagColor, g_Cache[client].customTag);
		}
	}
}

/**
 * Full display name: symbols, front name tag, held title, birthday badge, dyed name, back name tag, sponsor star.
 * A player holds at most one title tag (the server sends the highest-priority one). With a birthday too the
 * order is title, birthday, name: the title is the rarer one, the birthday badge stays next to the name.
 */
void Format_Name(int client, char[] out, int maxlen)
{
	char name[CHAT_MAX_NAME], symbols[128], front[96], back[112];
	Format_NameDye(client, name, sizeof(name));
	if (g_Cache[client].birthday)
	{
		Format(name, sizeof(name), "%s%s", CHAT_BIRTHDAY_TAG, name);
	}
	if (g_Cache[client].titleTag[0] != '\0')
	{
		Format(name, sizeof(name), "\x07%s%s %s", g_Cache[client].titleColor[0] != '\0' ? g_Cache[client].titleColor : "FFFFFF",
			g_Cache[client].titleTag, name);
	}
	Format_Symbols(client, symbols, sizeof(symbols));
	NameTags_Format(client, front, sizeof(front), back, sizeof(back));
	Format(out, maxlen, "%s%s%s%s", symbols, front, name, back);
	if (Cache_IsSponsor(client))
	{
		Format(out, maxlen, "%s★ Sponsor %s", C_SPONSOR, out);
	}
}

/** Level-tier prefix (legacy tier 1–8 colours + stars, then prestige ranges). */
static void Format_LevelTier(int level, char[] out, int maxlen)
{
	if (level < 1)
	{
		level = 1;
	}
	if (level <= 1200)
	{
		int tier = (level - 1) / 150;
		int shown = level - tier * 150;
		int color = (shown - 1) / 25;
		char stars[32];
		stars[0] = '\0';
		for (int i = 0; i < tier; i++)
		{
			StrCat(stars, sizeof(stars), "★");
		}
		if (tier == 0)
		{
			Format(out, maxlen, "\x07%sLvl %d %s| ", g_sTierColors[color], shown, C_WHITE);
		}
		else
		{
			Format(out, maxlen, "\x07%sLvl %d %s%s| ", g_sTierColors[color], shown, stars, C_WHITE);
		}
		return;
	}
	char stars[96];
	stars[0] = '\0';
	if (level <= 2700)
	{
		int band = (level - 1201) / 500;           // 0 bronze, 1 silver, 2 gold
		int base = 1200 + band * 500;
		int count = (level - base - 1) / 100 + 1;  // 1..5
		static const char bandColors[][] = { "9f5538", "afbdc3", "cca917" };
		for (int i = 0; i < count; i++)
		{
			StrCat(stars, sizeof(stars), "★");
		}
		Format(out, maxlen, "\x07%sLvl %d %s%s| ", bandColors[band], level - (base + (count - 1) * 100), stars, C_WHITE);
		return;
	}
	if (level <= 3200)
	{
		int count = (level - 2701) / 100 + 1;
		for (int i = 0; i < count; i++)
		{
			StrCat(stars, sizeof(stars), "★");
		}
		Format(out, maxlen, "\x0730405fLvl %d \x07cca917%s%s| ", level - (2700 + (count - 1) * 100), stars, C_WHITE);
		return;
	}
	int count = level > 3600 ? 5 : (level - 3201) / 100 + 1;
	for (int i = 0; i < count; i++)
	{
		StrCat(stars, sizeof(stars), i % 2 == 0 ? "\x07BBD3FF★" : "\x07D5C68C★");
	}
	int shown = level > 3600 ? level - 3600 : level - (3200 + (count - 1) * 100);
	Format(out, maxlen, "\x07343846Lvl %d %s%s| ", shown, stars, C_WHITE);
}

static void Format_Big(int client, int value, char[] out, int maxlen)
{
	if (g_Cache[client].shortPrefix)
	{
		Titan_FormatBigNumber(value, out, maxlen);
	}
	else
	{
		Titan_FormatNumber(value, out, maxlen);
	}
}

static float Format_Kdr(int kills, int deaths)
{
	if (kills > 0 && deaths > 0)
	{
		return float(kills) / float(deaths);
	}
	return float(kills);
}

/** "I ♥ X" when the player does not hold the special tag. */
static void Format_Special(bool eligible, const char[] tag, const char[] fan, char[] out, int maxlen)
{
	if (eligible)
	{
		Format(out, maxlen, "%s %s| ", tag, C_WHITE);
	}
	else
	{
		Format(out, maxlen, "I \x07EF4293♥ %s%s | ", C_WHITE, fan);
	}
}

/** The prefix part of `FormatChatRank` for `prefix` (1..25). */
void Format_Prefix(int client, int prefix, char[] out, int maxlen)
{
	char value[48];
	out[0] = '\0';
	switch (prefix)
	{
		case 1: Format_LevelTier(g_Cache[client].level, out, maxlen);
		case 2:
		{
			Format_Big(client, g_Cache[client].level, value, sizeof(value));
			Format(out, maxlen, "Lvl %s | ", value);
		}
		case 3:
		{
			Format_Big(client, g_Cache[client].score, value, sizeof(value));
			Format(out, maxlen, "%s XP | ", value);
		}
		case 4:
		{
			Titan_FormatNumber(g_Cache[client].rankGlobal, value, sizeof(value));
			Format(out, maxlen, "#%s | ", value);
		}
		case 5:
		{
			Titan_FormatNumber(g_Cache[client].rankNational, value, sizeof(value));
			Format(out, maxlen, "#%s %s | ", value, g_Cache[client].country);
		}
		case 6:
		{
			Format_Big(client, g_Cache[client].credits / 100, value, sizeof(value));
			Format(out, maxlen, "$%s | ", value);
		}
		case 7:
		{
			Format_Big(client, g_Cache[client].gems, value, sizeof(value));
			Format(out, maxlen, "%s Gems | ", value);
		}
		case 8:
		{
			Format_Big(client, g_Cache[client].kills, value, sizeof(value));
			Format(out, maxlen, "%s Kills | ", value);
		}
		case 9:
		{
			Format_Big(client, g_Cache[client].assists, value, sizeof(value));
			Format(out, maxlen, "%s Assists | ", value);
		}
		case 10:
		{
			Format_Big(client, g_Cache[client].deaths, value, sizeof(value));
			Format(out, maxlen, "%s Deaths | ", value);
		}
		case 11:
		{
			Format_Big(client, g_Cache[client].roundsWon, value, sizeof(value));
			Format(out, maxlen, "%s Rounds Won | ", value);
		}
		case 12: Format(out, maxlen, "%02.1f KDR | ", Format_Kdr(g_Cache[client].kills, g_Cache[client].deaths));
		case 13:
		{
			Format_Big(client, g_Cache[client].robotKills, value, sizeof(value));
			Format(out, maxlen, "%s Robot Kills | ", value);
		}
		case 14:
		{
			Format_Big(client, g_Cache[client].robotAssists, value, sizeof(value));
			Format(out, maxlen, "%s Robot Assists | ", value);
		}
		case 15:
		{
			Format_Big(client, g_Cache[client].robotDeaths, value, sizeof(value));
			Format(out, maxlen, "%s Robot Deaths | ", value);
		}
		case 16: Format(out, maxlen, "%02.1f Robot KDR | ", Format_Kdr(g_Cache[client].robotKills, g_Cache[client].robotDeaths));
		case 17, 18:
		{
			char ip[64], code2[3], code3[4];
			GetClientIP(client, ip, sizeof(ip));
			if (prefix == 17)
			{
				Format(out, maxlen, "%s | ", GeoipCode2(ip, code2) ? code2 : "??");
			}
			else
			{
				Format(out, maxlen, "%s | ", GeoipCode3(ip, code3) ? code3 : "???");
			}
		}
		case 19: Format_Special(g_Cache[client].youtube[0] != '\0', "\x07FF0000YouTuber", "YouTube", out, maxlen);
		case 20: Format_Special(g_Cache[client].twitch[0] != '\0', "\x079147ffTwitch Streamer", "Twitch", out, maxlen);
		case 21: Format_Special(CheckCommandAccess(client, "custom4_admin", ADMFLAG_CUSTOM4, false) || g_Cache[client].plus,
			"\x07EF4293Titan+", "Titan+", out, maxlen);
		case 22: Format_Special(CheckCommandAccess(client, "generic_admin", ADMFLAG_GENERIC, false), "\x07CF7336Staff", "Staff", out, maxlen);
		case 23: Format_Special(CheckCommandAccess(client, "custom1_admin", ADMFLAG_CUSTOM1, false), "\x0788dd3bMod", "Mods", out, maxlen);
		case 24: Format_Special(
			(CheckCommandAccess(client, "generic_admin", ADMFLAG_GENERIC, false) && !CheckCommandAccess(client, "custom1_admin", ADMFLAG_CUSTOM1, false))
				|| CheckCommandAccess(client, "root_admin", ADMFLAG_ROOT, false),
			"\x078a45eeAdmin", "Admins", out, maxlen);
		case 25: Format_Special(CheckCommandAccess(client, "root_admin", ADMFLAG_ROOT, false), "\x074bdeffDeveloper", "Developers", out, maxlen);
	}
}

/** Prefix + name as the chat shows it (dodgeball servers show the skill rating instead). */
void Format_ChatName(int client, char[] out, int maxlen)
{
	char name[CHAT_MAX_FORMATTED], prefix[128];
	Format_Name(client, name, sizeof(name));
	int choice = g_Cache[client].prefix;
	if (choice == CHAT_PREFIX_OFF)
	{
		strcopy(out, maxlen, name);
		return;
	}
	if (Chat_IsDodgeball())
	{
		if (choice == CHAT_PREFIX_RANDOM)
		{
			strcopy(out, maxlen, name);
			return;
		}
		int sr = g_Cache[client].dodgeballSr;
		char color[8];
		if (sr <= 1499) strcopy(color, sizeof(color), "9f5538");
		else if (sr <= 1999) strcopy(color, sizeof(color), "afbdc3");
		else if (sr <= 2499) strcopy(color, sizeof(color), "cca917");
		else if (sr <= 2999) strcopy(color, sizeof(color), "30405f");
		else if (sr <= 3499) strcopy(color, sizeof(color), "8b8bfd");
		else if (sr <= 3999) strcopy(color, sizeof(color), "ffff00");
		else strcopy(color, sizeof(color), "f8ffff");
		Format(out, maxlen, "\x07%s%d SR %s| %s %s@ %d mph", color, sr, C_WHITE, name, C_WHITE, g_Cache[client].dodgeballSpeed);
		return;
	}
	if (choice == CHAT_PREFIX_RANDOM)
	{
		choice = GetRandomInt(1, 18);
	}
	Format_Prefix(client, choice, prefix, sizeof(prefix));
	Format(out, maxlen, "%s%s", prefix, name);
}
