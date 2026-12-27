// titan-chat: the role icons before a name in chat (#1241, #1342,
// `profile.chatIcons`) and the admin XP rank of staff (#1164, `profile.adminBadge`).
// The icons are the site's role marks (contracts/role-marks.ts), sent by the
// API as parts (`color` RRGGBB, `glyph`): the staff star (Admin purple, Mod
// green), the Titan+ pink heart (not for staff, as on the site) and the
// Contributor teal diamond. Chat shows no admin or contributor level, to
// anyone (#1308): only the one known symbol of each icon is drawn, so an older
// API that still sends a rank's sparkles shows no level either. The API leaves
// out what the player hides (undercover, Role Icons off). Levels stay on the
// profile and the website. Titles never show in chat, only over the head (#945,
// titan-hud). `!adminlevel` lists the rank and level of the staff in game
// (staff only). Rank colours of the list as on the website
// (components/admin-xp/rank-badge.tsx), Recruit a lighter grey to read on the
// dark chat.

#define ADMIN_BADGE_MAX 64
#define CHAT_ICON_PARTS 3
/** The Titan+ heart of an API without `profile.chatIcons.plus` (before #1342): the role mark's pink. */
#define CHAT_PLUS_ICON_FALLBACK "\x07EF4293❤"

static const char g_sAdminRanks[][] = { "recruit", "warden", "sentinel", "marshal", "overseer", "paragon" };
static const char g_sAdminRankColors[][] = { "9CA3AF", "2B7FD0", "0F9488", "C2621A", "8A45EE", "B8860B" };

void AdminBadge_Init()
{
	RegAdminCmd("sm_adminlevel", AdminBadge_Command, ADMFLAG_GENERIC, "sm_adminlevel - Team levels: rank and level of the staff in game");
}

/**
 * One icon of `profile.chatIcons` as colour codes: "\x07RRGGBB<glyph>", or ""
 * without one. Only the icon's own symbol is kept (★ staff, ❤ Titan+, ◆
 * Contributor): the sparkles of an admin rank (✦ ✧) are a level and never
 * show in chat (#1308). Server text, still never trusted as format text: a
 * colour must be six hex digits and colour bytes are taken out of a glyph.
 * False when the API has no such list at all (an older API).
 */
static bool AdminBadge_LoadIcon(int client, const char[] path, const char[] symbol, char[] out, int maxlen)
{
	out[0] = '\0';
	int parts = TitanAPI_GetArrayLength(client, path);
	if (parts < 0)
	{
		return false;
	}
	if (parts > CHAT_ICON_PARTS)
	{
		parts = CHAT_ICON_PARTS;
	}
	char key[64], color[16], glyph[16];
	for (int i = 0; i < parts; i++)
	{
		FormatEx(key, sizeof(key), "%s.%d.color", path, i);
		if (!TitanAPI_GetString(client, key, color, sizeof(color)) || strlen(color) != 6 || !Titan_IsValidHex(color))
		{
			continue;
		}
		FormatEx(key, sizeof(key), "%s.%d.glyph", path, i);
		if (!TitanAPI_GetString(client, key, glyph, sizeof(glyph)))
		{
			continue;
		}
		Chat_StripColorBytes(glyph);
		if (!StrEqual(glyph, symbol))
		{
			continue;
		}
		FormatEx(out, maxlen, "\x07%s%s", color, glyph);
		return true;
	}
	return true;
}

/** Read the role icons of `profile.chatIcons` and `profile.adminBadge` into the cache (rank "" = no badge). */
void AdminBadge_Load(int client, ChatCache c)
{
	AdminBadge_LoadIcon(client, "profile.chatIcons.staff", "★", c.staffIcon, sizeof(c.staffIcon));
	AdminBadge_LoadIcon(client, "profile.chatIcons.contributor", "◆", c.contributorIcon, sizeof(c.contributorIcon));
	if (!AdminBadge_LoadIcon(client, "profile.chatIcons.plus", "❤", c.plusIcon, sizeof(c.plusIcon))
		&& c.plus && c.staffIcon[0] == '\0')
	{
		// An API from before #1342: the heart from the Titan+ subscription itself.
		strcopy(c.plusIcon, sizeof(c.plusIcon), CHAT_PLUS_ICON_FALLBACK);
	}
	bool contributor;
	c.contributor = TitanAPI_GetBool(client, "profile.contributor", contributor) && contributor;
	c.adminLevel = 0;
	c.adminRankName[0] = '\0';
	if (!TitanAPI_GetString(client, "profile.adminBadge.rank", c.adminRank, sizeof(c.adminRank))
		|| !TitanAPI_GetString(client, "profile.adminBadge.rankName", c.adminRankName, sizeof(c.adminRankName)))
	{
		c.adminRank[0] = '\0';
		c.adminRankName[0] = '\0';
		return;
	}
	Chat_StripColorBytes(c.adminRankName);
	if (c.adminRank[0] == '\0' || c.adminRankName[0] == '\0')
	{
		c.adminRank[0] = '\0';
		return;
	}
	int level;
	if (TitanAPI_GetInt(client, "profile.adminBadge.level", level) && level > 0)
	{
		c.adminLevel = level;
	}
}

static void AdminBadge_Color(const char[] rank, char[] out, int maxlen)
{
	strcopy(out, maxlen, g_sAdminRankColors[0]);
	for (int i = 0; i < sizeof(g_sAdminRanks); i++)
	{
		if (StrEqual(rank, g_sAdminRanks[i]))
		{
			strcopy(out, maxlen, g_sAdminRankColors[i]);
			return;
		}
	}
}

/** "[Rank] " / "[Rank Lv N] " in the rank colour (the !adminlevel list), or "" without a badge. */
void AdminBadge_Format(int client, bool withLevel, char[] out, int maxlen)
{
	out[0] = '\0';
	if (g_Cache[client].adminRank[0] == '\0')
	{
		return;
	}
	char color[8];
	AdminBadge_Color(g_Cache[client].adminRank, color, sizeof(color));
	if (withLevel && g_Cache[client].adminLevel > 0)
	{
		Format(out, maxlen, "\x07%s[%s Lv %d] ", color, g_Cache[client].adminRankName, g_Cache[client].adminLevel);
	}
	else
	{
		Format(out, maxlen, "\x07%s[%s] ", color, g_Cache[client].adminRankName);
	}
}

/**
 * The role icons before the name, then a space: the staff star or the Titan+
 * heart, then the Contributor diamond; "" for players (no level, #1308).
 */
void AdminBadge_Icons(int client, char[] out, int maxlen)
{
	FormatEx(out, maxlen, "%s%s%s", g_Cache[client].staffIcon, g_Cache[client].plusIcon, g_Cache[client].contributorIcon);
	if (out[0] != '\0')
	{
		StrCat(out, maxlen, " ");
	}
}

public Action AdminBadge_Command(int client, int args)
{
	int shown;
	char badge[ADMIN_BADGE_MAX], player[MAX_NAME_LENGTH];
	for (int target = 1; target <= MaxClients; target++)
	{
		if (!Chat_IsHuman(target) || g_Cache[target].adminRank[0] == '\0')
		{
			continue;
		}
		AdminBadge_Format(target, true, badge, sizeof(badge));
		if (GetCmdReplySource() == SM_REPLY_TO_CONSOLE)
		{
			strcopy(badge, sizeof(badge), badge[7]); // a console prints the colour code as it is
		}
		Titan_CleanClientName(target, player, sizeof(player));
		ReplyToCommand(client, "%s%s%s", TITAN_TAG_PLAIN, badge, player);
		shown++;
	}
	if (shown == 0)
	{
		ReplyToCommand(client, "%sNo staff with an admin rank is in game.", TITAN_TAG_PLAIN);
	}
	return Plugin_Handled;
}
