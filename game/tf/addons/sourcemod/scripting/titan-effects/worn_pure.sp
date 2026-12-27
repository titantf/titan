// titan-effects: the rules of worn.sp that need no player and no string table
// (tests/test-titan-effects.sp).

/** A file nobody here has had equipped for this long is no longer offered. */
#define WORN_DAYS 3
/** Goes up when the list starts to remember another kind of item: each server then reads its saved loadouts again. */
#define WORN_KINDS 2
/**
 * TF2 fetches the files of a first join one by one, about a quarter of a second each (#1690). So the list
 * fills the downloads table up to WORN_LIST_GOAL files only, with at most WORN_OFFER_FILES of its own. On a
 * map that needs many files itself it still offers WORN_OFFER_LEAST.
 */
#define WORN_LIST_GOAL 60
#define WORN_OFFER_FILES 24
#define WORN_OFFER_LEAST 10
/** What the next step of WornPure_Key is worth: more than any file here is old. */
#define WORN_KEY_STEP 604800

/** What an item of a loadout slot shows or plays to others. */
enum WornKind
{
	WornKind_None,
	WornKind_Sprite, // emotes and sprays
	WornKind_Trail,
	WornKind_Battle,
	WornKind_Medic,
	WornKind_Death,
	WornKind_Taunt,
	WornKind_Uber,
	WornKind_Mention,
	WornKind_Afk
}

/**
 * The folders of the items other players see or hear (DEFAULT_FOLDERS of
 * scripts/game/content-defaults.ts). Dispenser (22), round-end (24), spawn (78)
 * and upgrade station music (81) stay optional: those files are big. Only our own
 * Christmas tracks of 22 and 78 are here, as only FastDL has them. The AFK
 * designs are single files of a folder (afk_sprite.sp). Mention sounds (107) are
 * heard by their owner only, but a short one a creator made has no other way to
 * them (#2013).
 */
static const char s_sWornFolders[][] =
{
	"materials/Titan2/Content/Items/emote/",
	"materials/Titan2/Content/Items/trail/",
	"sound/Titan2.1/Content/Items/6/",
	"sound/Titan2.1/Content/Items/7/",
	"sound/Titan2.1/Content/Items/8/",
	"sound/Titan2.1/Content/Items/9/",
	"sound/Titan2.1/Content/Items/15/",
	"sound/Titan2.1/Content/Items/107/",
	"materials/Titan2/Content/Misc/AFK_",
	"sound/Titan2.1/Content/Items/22/xmas_",
	"sound/Titan2.1/Content/Items/78/xmas_",
};

/** Only a plain path in an item folder: never a file of the game itself ("sound/vo/...") or "..". */
bool WornPure_IsItemFile(const char[] path)
{
	int len = strlen(path);
	for (int i = 0; i < len; i++)
	{
		int c = path[i];
		if (!(IsCharAlpha(c) || IsCharNumeric(c) || c == '_' || c == '-' || c == '/' || c == '.'))
		{
			return false;
		}
	}
	if (StrContains(path, "..") != -1)
	{
		return false;
	}
	for (int i = 0; i < sizeof(s_sWornFolders); i++)
	{
		if (strncmp(path, s_sWornFolders[i], strlen(s_sWornFolders[i])) == 0)
		{
			return true;
		}
	}
	return false;
}

/** The texture of a sprite material: the same name with ".vtf". False when it is no ".vmt". */
bool WornPure_Texture(const char[] material, char[] texture, int maxlen)
{
	int dot = strlen(material) - 4;
	if (dot < 1 || !StrEqual(material[dot], ".vmt"))
	{
		return false;
	}
	strcopy(texture, maxlen, material);
	ReplaceString(texture, maxlen, ".vmt", ".vtf");
	return true;
}

/** A ".vtf", which goes with the ".vmt" of the same name. */
bool WornPure_IsTexture(const char[] path)
{
	int dot = strlen(path) - 4;
	return dot > 0 && StrEqual(path[dot], ".vtf");
}

/** How many files the list may add to a downloads table that has `inTable` files already (#1690). */
int WornPure_Room(int inTable)
{
	int room = WORN_LIST_GOAL - inTable;
	if (room > WORN_OFFER_FILES)
	{
		return WORN_OFFER_FILES;
	}
	return room < WORN_OFFER_LEAST ? WORN_OFFER_LEAST : room;
}

/**
 * The higher, the sooner a file is offered: AFK designs first (few, and everyone sees them for long), then what
 * players look at and the sounds no pack has (`onlyFastDl`), then the other sounds; of each the last used first.
 */
int WornPure_Key(const char[] path, int at, bool onlyFastDl)
{
	if (StrContains(path, "/Misc/AFK_") != -1)
	{
		return at + 2 * WORN_KEY_STEP;
	}
	return onlyFastDl || strncmp(path, "materials/", 10) == 0 ? at + WORN_KEY_STEP : at;
}

/** True when `at` (unix time) is too long ago. */
bool WornPure_IsOld(int at, int now)
{
	return now - at > WORN_DAYS * 86400;
}

/** The first line "since <unix time>" of the data file; false for any other line. */
bool WornPure_Since(const char[] line, int now, int &since)
{
	if (strncmp(line, "since ", 6) != 0)
	{
		return false;
	}
	since = StringToInt(line[6]);
	if (since > now)
	{
		since = now; // written while the clock was wrong
	}
	return since > 0;
}

/** The line "kinds <number>" of the data file: the WORN_KINDS the list was filled with. */
bool WornPure_Kinds(const char[] line, int &kinds)
{
	if (strncmp(line, "kinds ", 6) != 0)
	{
		return false;
	}
	kinds = StringToInt(line[6]);
	return kinds > 0;
}

/** The kind of a loadout slot: "<slot>.function", with the number of the slot behind emotes, sprays and battle calls. */
WornKind WornPure_SlotKind(const char[] slot)
{
	char name[32];
	int len = SplitString(slot, ".", name, sizeof(name));
	if (len == -1 || !StrEqual(slot[len], "function"))
	{
		return WornKind_None;
	}
	int end = strlen(name);
	while (end > 0 && IsCharNumeric(name[end - 1]))
	{
		end--;
	}
	bool numbered = name[end] != '\0';
	name[end] = '\0';
	if (numbered)
	{
		if (StrEqual(name, "emote") || StrEqual(name, "spray"))
		{
			return WornKind_Sprite;
		}
		return StrEqual(name, "battlecall") ? WornKind_Battle : WornKind_None;
	}
	if (StrEqual(name, "trail"))
	{
		return WornKind_Trail;
	}
	if (StrEqual(name, "mediccry"))
	{
		return WornKind_Medic;
	}
	if (StrEqual(name, "deathcry"))
	{
		return WornKind_Death;
	}
	if (StrEqual(name, "taunt"))
	{
		return WornKind_Taunt;
	}
	if (StrEqual(name, "mentionsound"))
	{
		return WornKind_Mention;
	}
	if (StrEqual(name, "afksprite"))
	{
		return WornKind_Afk;
	}
	return StrEqual(name, "ubercharge") ? WornKind_Uber : WornKind_None;
}

/** One line "<unix time> <path>" of the data file; false for a line to leave out. */
bool WornPure_Parse(const char[] line, int now, int &at, char[] path, int maxlen)
{
	int space = FindCharInString(line, ' ');
	if (space < 1)
	{
		return false;
	}
	at = StringToInt(line);
	if (at > now)
	{
		at = now; // written while the clock was wrong
	}
	strcopy(path, maxlen, line[space + 1]);
	return !WornPure_IsOld(at, now) && WornPure_IsItemFile(path);
}
