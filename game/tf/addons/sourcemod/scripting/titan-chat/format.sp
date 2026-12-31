// titan-chat: name and prefix formatting (legacy titan/chat/stock.sp:
// FormatChatRank, FormatDodgeballSkillRating, FormatName, FormatNameDye,
// FormatChatSymbol). The Titan+ tag is custom-tag.sp. Names are inserted with %N / %s, never as a format.

static const char g_sTierColors[][] = { "B0C3D9", "5E98D9", "4B69FF", "8847FF", "D32CE6", "EB4B4B" };

static bool Format_IsHex(int c)
{
	return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
}

/**
 * Takes the website's colour tags (`<#rrggbb>`, `<#rrggbbaa>`) out of a name,
 * the way plainPlayerName does on the site (packages/contracts colour-codes.ts):
 * the game draws no such tag, so "<#ef8141>Poot Man" reads "Poot Man" (#1263).
 * Only six or eight hex digits count, so "<3 Medic #1 <#abc>" stays as it is.
 */
void Format_StripNameTags(char[] text)
{
	int w = 0;
	int r = 0;
	while (text[r] != '\0')
	{
		if (text[r] == '<' && text[r + 1] == '#')
		{
			int digits = 0;
			while (digits < 8 && Format_IsHex(text[r + 2 + digits]))
			{
				digits++;
			}
			if ((digits == 6 || digits == 8) && text[r + 2 + digits] == '>')
			{
				r += 3 + digits;
				continue;
			}
		}
		text[w++] = text[r++];
	}
	text[w] = '\0';
}

/**
 * The in-game name on one line, without filler (Titan_CleanNameText, #1537) and
 * without colour tags (Format_StripNameTags), unless only the tags are left.
 */
void Format_CleanName(int client, char[] out, int maxlen)
{
	Titan_CleanClientName(client, out, maxlen);
	char clean[MAX_NAME_LENGTH];
	strcopy(clean, sizeof(clean), out);
	Format_StripNameTags(clean);
	TrimString(clean);
	if (clean[0] != '\0')
	{
		strcopy(out, maxlen, clean);
	}
}

/** Name in its team / name-dye colour (sponsor pink overrides), colour tags taken out. */
void Format_NameDye(int client, char[] out, int maxlen)
{
	int team = GetClientTeam(client);
	char name[MAX_NAME_LENGTH];
	Format_CleanName(client, name, sizeof(name));
	if (Cache_IsSponsor(client))
	{
		Format(out, maxlen, "%s%s%s", C_SPONSOR, name, C_WHITE);
		return;
	}
	if (g_Cache[client].nameDyeRed[0] != '\0' && (team == 2 || team == 3))
	{
		Format(out, maxlen, "\x07%s%s%s", team == 2 ? g_Cache[client].nameDyeRed : g_Cache[client].nameDyeBlu, name, C_WHITE);
		return;
	}
	if (team == 2)
	{
		Format(out, maxlen, "%s%s%s", C_TEAM_RED, name, C_WHITE);
	}
	else if (team == 3)
	{
		Format(out, maxlen, "%s%s%s", C_TEAM_BLU, name, C_WHITE);
	}
	else
	{
		Format(out, maxlen, "%s%s%s", C_WHITE, name, C_WHITE);
	}
}

/**
 * Full display name: role icons (staff, Titan+, contributor: adminbadge.sp), the mark of a booster of this
 * server (boosters.sp, not with `booster` false: a line for the other servers), symbols, front name tag,
 * birthday badge, dyed name, back name tag, sponsor star.
 * No title: the worn title floats over the head (titan-hud), never in chat (#945, #1241).
 * When `maxlen` is short it loses colours before letters, never half a code (Titan_FitStyled, #1644).
 * `rainbow` marks the Titan+ rainbow parts, for a line Rainbow_Paint goes over.
 */
void Format_Name(int client, char[] out, int maxlen, bool rainbow = false, bool booster = true)
{
	char name[CHAT_MAX_NAME], symbols[128], front[NAME_TAG_MAX], back[NAME_TAG_MAX], icons[2 * ADMIN_BADGE_MAX], mark[16];
	char full[CHAT_MAX_FORMATTED];
	Cache_Restore(client); // a map change: the kept icons and tags until titan-api has the player (#1311)
	Format_NameDye(client, name, sizeof(name));
	if (rainbow && g_Cache[client].rainbowName)
	{
		// The name and its colour go between the marks, the white after it does not.
		name[strlen(name) - strlen(C_WHITE)] = '\0';
		Format(name, sizeof(name), "%s%s%s%s", RAINBOW_OPEN_TEXT, name, RAINBOW_CLOSE_TEXT, C_WHITE);
	}
	if (g_Cache[client].birthday)
	{
		Format(name, sizeof(name), "%s%s", CHAT_BIRTHDAY_TAG, name);
	}
	CustomTag_Format(client, symbols, sizeof(symbols), rainbow && g_Cache[client].rainbowTag);
	NameTags_Format(client, front, sizeof(front), back, sizeof(back));
	AdminBadge_Icons(client, icons, sizeof(icons));
	if (booster)
	{
		Boosters_Mark(client, mark, sizeof(mark));
	}
	FormatEx(full, sizeof(full), "%s%s%s%s%s%s%s", Cache_IsSponsor(client) ? C_SPONSOR ... "★ Sponsor " : "", icons, mark, symbols, front,
		name, back);
	Titan_FitStyled(full, maxlen);
	strcopy(out, maxlen, full);
}

/** TitanChat_FormatName (include/titan/chat.inc): Format_Name for other plugins. */
void Format_RegisterNatives()
{
	CreateNative("TitanChat_FormatName", Native_FormatName);
}

public any Native_FormatName(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (client < 1 || client > MaxClients || !IsClientInGame(client))
	{
		return false;
	}
	// Fitted to the caller's buffer with room for the closing white (#1644).
	int maxlen = GetNativeCell(3);
	int size = maxlen < CHAT_MAX_FORMATTED ? maxlen : CHAT_MAX_FORMATTED;
	char name[CHAT_MAX_FORMATTED];
	Format_Name(client, name, size - strlen(C_WHITE));
	StrCat(name, sizeof(name), C_WHITE);
	SetNativeString(2, name, maxlen);
	return true;
}

/**
 * Level-tier prefix (legacy tier 1–8 colours + stars, then prestige ranges) of
 * the shown level: the plain current one, after a rebirth as well (#1916). The
 * prefix is the legacy text.
 */
static void Format_LevelTier(int level, char[] out, int maxlen)
{
	if (level < 1)
	{
		level = 1;
	}
	char number[TITAN_LEVEL_TEXT];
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
		TitanLevel_FormatChat(shown, g_sTierColors[color], number, sizeof(number), false);
		if (tier == 0)
		{
			Format(out, maxlen, "\x07%sLvl %s %s| ", g_sTierColors[color], number, C_WHITE);
		}
		else
		{
			Format(out, maxlen, "\x07%sLvl %s %s%s| ", g_sTierColors[color], number, stars, C_WHITE);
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
		TitanLevel_FormatChat(level - (base + (count - 1) * 100), bandColors[band], number, sizeof(number), false);
		Format(out, maxlen, "\x07%sLvl %s %s%s| ", bandColors[band], number, stars, C_WHITE);
		return;
	}
	if (level <= 3200)
	{
		int count = (level - 2701) / 100 + 1;
		for (int i = 0; i < count; i++)
		{
			StrCat(stars, sizeof(stars), "★");
		}
		TitanLevel_FormatChat(level - (2700 + (count - 1) * 100), "30405f", number, sizeof(number), false);
		Format(out, maxlen, "\x0730405fLvl %s \x07cca917%s%s| ", number, stars, C_WHITE);
		return;
	}
	int count = level > 3600 ? 5 : (level - 3201) / 100 + 1;
	for (int i = 0; i < count; i++)
	{
		StrCat(stars, sizeof(stars), i % 2 == 0 ? "\x07BBD3FF★" : "\x07D5C68C★");
	}
	int shown = level > 3600 ? level - 3600 : level - (3200 + (count - 1) * 100);
	TitanLevel_FormatChat(shown, "343846", number, sizeof(number), false);
	Format(out, maxlen, "\x07343846Lvl %s %s%s| ", number, stars, C_WHITE);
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

/**
 * May this player show the special prefix `prefix` (Titan+, Staff, Mod, Admin,
 * Developer)? One rule with the !settings menu, the website and the API
 * (titantf/titan#729): the option's access in the shared settings list, by
 * the website role and Titan+, staff counting as Titan+. SourceMod flags no
 * longer decide it, so the chat never refuses a choice the menu offered. It
 * fails closed: without the player's roles only Everyone options pass.
 */
bool Format_PrefixAllowed(int client, int prefix)
{
	int def = TitanSettings_Find("chatPrefix");
	int row = def == -1 ? -1 : TitanSettings_OptionRow(def, prefix);
	return row != -1 && TitanSettings_MayUse(client, g_TitanSettingOptions[row].access);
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

/** The prefix part of `FormatChatRank` for `prefix` (1..32). */
void Format_Prefix(int client, int prefix, char[] out, int maxlen)
{
	char value[48];
	out[0] = '\0';
	switch (prefix)
	{
		case 1: Format_LevelTier(g_Cache[client].level, out, maxlen);
		case 2:
		{
			char number[24];
			Format_Big(client, g_Cache[client].level, number, sizeof(number));
			TitanLevel_Join(number, value, sizeof(value));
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
			Format_Big(client, g_Cache[client].dollars, value, sizeof(value));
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
		case 21: Format_Special(Format_PrefixAllowed(client, 21), CHAT_PLUS_TAG, "Titan+", out, maxlen);
		case 22, 23, 24, 25:
		{
			if (Format_RoleShownByIcon(client, prefix))
			{
				return;
			}
			switch (prefix)
			{
				case 22: Format_Special(Format_PrefixAllowed(client, 22), "\x07CF7336Staff", "Staff", out, maxlen);
				case 23: Format_Special(false, "", "Mods", out, maxlen);
				case 24: Format_Special(false, "", "Admins", out, maxlen);
				case 25: Format_Special(Format_PrefixAllowed(client, 25), "\x074bdeffDeveloper", "Developers", out, maxlen);
			}
		}
		case 26: Format_Special(g_Cache[client].contributor, CHAT_CONTRIBUTOR_TAG, "Contributors", out, maxlen);
		case 27, 28, 29, 30, 31, 32: Format_Own(client, out, maxlen);
	}
}

/** Season Rank, Season High, Guild Tag, Season Badge, Title (#814); the level tier for a player who has none (any more), and for 29, the old Rebirth (#1916). */
static void Format_Own(int client, char[] out, int maxlen)
{
	if (g_Cache[client].ownPrefix[0] == '\0')
	{
		Format_LevelTier(g_Cache[client].level, out, maxlen);
		return;
	}
	Format(out, maxlen, "\x07%s%s %s| ", g_Cache[client].ownPrefixColor, g_Cache[client].ownPrefix, C_WHITE);
}

/**
 * The Titan+ prefix colour (plus.chatPrefixColor, #373): the prefix loses its
 * own colours and shows in this one. The special tags (19..26: YouTube to
 * Contributor) keep their colours, which say what they are.
 */
static void Format_PaintPrefix(int client, int prefix, char[] text, int maxlen)
{
	if (g_Cache[client].prefixColor[0] == '\0' || text[0] == '\0' || (prefix >= 19 && prefix <= 26))
	{
		return;
	}
	char plain[128];
	int w = 0;
	for (int r = 0; text[r] != '\0' && w < sizeof(plain) - 1; r++)
	{
		int digits = text[r] == '\x07' ? 6 : text[r] == '\x08' ? 8 : 0;
		if (digits == 0)
		{
			if (text[r] != '\x01')
			{
				plain[w++] = text[r];
			}
			continue;
		}
		while (digits > 0 && text[r + 1] != '\0')
		{
			r++;
			digits--;
		}
	}
	plain[w] = '\0';
	Format(text, maxlen, "\x07%s%s%s", g_Cache[client].prefixColor, plain, C_WHITE);
}

/**
 * One admin display (#1263): staff show their role by the staff icon before
 * the name (adminbadge.sp), never by a second "Admin |" or "Mod |" tag as
 * well. So a role prefix (22 Staff .. 25 Developer) the player holds shows
 * nothing when they wear the staff icon, and Mod and Admin show nothing at
 * all for mods and admins: without the icon they are undercover, and the tag
 * must not give them away. One toggle hides all of it: Undercover (Settings >
 * Privacy > Badges); Admin Level there hides only the level. Players without
 * the role keep the fan text ("I ♥ Admins |"); Staff and Developer without a
 * staff icon keep their tag.
 */
static bool Format_RoleShownByIcon(int client, int prefix)
{
	if (!Format_PrefixAllowed(client, prefix))
	{
		return false;
	}
	return g_Cache[client].staffIcon[0] != '\0' || prefix == 23 || prefix == 24;
}

/** Prefix + name as the chat shows it (dodgeball servers show the skill rating instead). `rainbow`, `booster`: see Format_Name. */
void Format_ChatName(int client, char[] out, int maxlen, bool rainbow = false, bool booster = true)
{
	char name[CHAT_MAX_FORMATTED], prefix[128];
	Format_Name(client, name, sizeof(name), rainbow, booster);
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
	Format_PaintPrefix(client, choice, prefix, sizeof(prefix));
	Format(out, maxlen, "%s%s", prefix, name);
}
