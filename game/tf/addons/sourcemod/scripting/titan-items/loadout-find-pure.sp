// titan-items: finding a loadout slot by name (#1914), the rules without game
// state (loadout_views.sp), so tests/test-titan-items-loadout.sp can run them.
// The search itself is the shared one (include/titan/search.inc); this file has
// the everyday words of the slots. A slot is found by its text: names with a
// "|" between them ("Name Paint|namedye|color|dye").
#include <titan/search>

/** Room for a slot's text: label, key and everyday words. */
#define LOADOUT_TEXT_LEN 192

/** Groups of the first loadout screen. */
enum
{
	LoadoutGroup_Looks = 0,
	LoadoutGroup_Names,
	LoadoutGroup_Sounds,
	LoadoutGroup_Use,
	LoadoutGroup_Messages, // also every slot this table does not know
	LoadoutGroup_Count
}

static const char g_LoadoutGroups[LoadoutGroup_Count][] =
{
	"Weapons and looks",
	"Names, tags and titles",
	"Music and sounds",
	"Emotes, sprays, consumables",
	"Messages and chat bubbles"
};

/**
 * Slot (without its number), its group and the other words players use for it:
 * "body" finds the ragdolls, "song" the music. The old names of renamed types
 * ("Name Dye", "Battle Call") are here too.
 */
stock const char g_LoadoutWords[][][] =
{
	{ "weapons", "0", "guns|melee|primary|secondary" },
	{ "badge", "0", "pin|icon" },
	{ "medal", "0", "level" },
	{ "trail", "0", "trails|particles" },
	{ "afksprite", "0", "away|icon" },
	{ "backbling", "0", "back" },
	{ "pet", "0", "animal" },
	{ "pethat", "0", "hats|cosmetic" },
	{ "buildinghat", "0", "hats|sentry|dispenser|teleporter|engineer" },
	{ "ragdoll", "0", "body|corpse|dead|death" },
	{ "killragdoll", "0", "body|corpse|dead|death" },
	{ "nametag", "1", "tags|prefix|before" },
	{ "nametagpost", "1", "tags|suffix" },
	{ "passivenametag", "1", "tags" },
	{ "namedye", "1", "color|colour|dye" },
	{ "chatdye", "1", "color|colour|dye" },
	{ "title", "1", "titles|player title" },
	{ "hudtitle", "1", "titles" },
	{ "buildingtitle", "1", "titles|sentry|dispenser|engineer" },
	{ "prefixdivider", "1", "separator" },
	{ "spectatortag", "1", "tags" },
	{ "deadtag", "1", "tags" },
	{ "dispenser", "2", "engineer|theme|song" },
	{ "spawnmusic", "2", "song|respawn" },
	{ "upgrademusic", "2", "song|shop" },
	{ "roundstartmusic", "2", "song" },
	{ "roundmusic", "2", "song" },
	{ "entrancetheme", "2", "song|join" },
	{ "spraysound", "2", "decal" },
	{ "taunt", "2", "song|dance|reaction" },
	{ "ubercharge", "2", "song|medic|reaction" },
	{ "charge", "2", "medic|sound" },
	{ "mediccry", "2", "medic cry|voice|sound" },
	{ "mentionsound", "2", "ping|chat|voice|sound" },
	{ "deathcry", "2", "die|dying|scream|voice|sound" },
	{ "battlecall", "2", "battle call|voice|sound" },
	{ "rem", "2", "round end music|mvp|anthem|song" },
	{ "emote", "3", "emoji" },
	{ "spray", "3", "decal|logo" },
	{ "consumable", "3", "use" },
	{ "joinmessage", "4", "connect" },
	{ "jointeammessage", "4", "connect" },
	{ "leavemessage", "4", "disconnect|quit" },
	{ "deathcard", "4", "kill" },
	{ "gravestone", "4", "grave|tomb|death" },
	{ "chatbubble", "4", "speech" }
};

/** The key or label of a numbered slot without its number: "emote3" -> "emote", "Emote 3" -> "Emote". */
stock void LoadoutFind_Family(const char[] name, char[] out, int maxlen)
{
	strcopy(out, maxlen, name);
	int len = strlen(out);
	while (len > 0 && IsCharNumeric(out[len - 1]))
	{
		out[--len] = '\0';
	}
	while (len > 0 && out[len - 1] == ' ')
	{
		out[--len] = '\0';
	}
}

/** The row of g_LoadoutWords of a slot key, or -1. */
static int LoadoutFind_WordsOf(const char[] key)
{
	char family[TITAN_SEARCH_LEN];
	LoadoutFind_Family(key, family, sizeof(family));
	for (int i = 0; i < sizeof(g_LoadoutWords); i++)
	{
		if (StrEqual(g_LoadoutWords[i][0], family))
		{
			return i;
		}
	}
	return -1;
}

/** The group a slot is listed in. */
stock int LoadoutFind_Group(const char[] key)
{
	int i = LoadoutFind_WordsOf(key);
	return i < 0 ? LoadoutGroup_Messages : StringToInt(g_LoadoutWords[i][1]);
}

/** Whether a slot can hold "Random": the site's canRandomizeSlot (loadout-slots.ts, #204, #945, #4285). */
stock bool LoadoutFind_CanBeRandom(const char[] key)
{
	char family[TITAN_SEARCH_LEN];
	LoadoutFind_Family(key, family, sizeof(family));
	return !StrEqual(family, "title") && !StrEqual(family, "medal") && !StrEqual(family, "pet")
		&& !StrEqual(family, "pethat") && !StrEqual(family, "buildinghat");
}

stock void LoadoutFind_GroupName(int group, char[] out, int maxlen)
{
	strcopy(out, maxlen, g_LoadoutGroups[group]);
}

/** Everything a slot is called: its label, its key and the everyday words. */
stock void LoadoutFind_Text(const char[] key, const char[] label, char[] out, int maxlen)
{
	int i = LoadoutFind_WordsOf(key);
	FormatEx(out, maxlen, "%s|%s", label, key);
	if (i >= 0)
	{
		Format(out, maxlen, "%s|%s", out, g_LoadoutWords[i][2]);
	}
}

/**
 * Which row of the slot list stands at place `row` when the slot at place
 * `moved` comes right after the cosmetics (place 0), as on titan.tf (#7004).
 * Without such a slot (`moved` below 1) every row stays where it is.
 */
stock int LoadoutFind_Row(int row, int moved)
{
	if (moved < 1 || row < 1 || row > moved)
	{
		return row;
	}
	return row == 1 ? moved : row - 1;
}
