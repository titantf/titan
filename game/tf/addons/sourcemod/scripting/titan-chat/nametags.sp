// titan-chat: the two name tags around a player's name. Loadout slot `nametag`
// (3) prints before the name, `nametagpost` (60) after it: the slot decides the
// side. Same rule as @hype/contracts/name-tags (`tagFromItem`, `fitName`): a
// tag is shown whole or not at all, and the name is never cut for a tag.

/**
 * Bytes for "front tag + name + back tag" in one chat line (contract
 * NAME_ROOM.gameChat). SayText2 carries 252 bytes; the rest is left to the
 * 127 byte message, "*DEAD*(TEAM)", the colour codes and the chat prefix.
 */
#define NAME_TAG_ROOM 48

/** The first "#RRGGBB" code in an item name (without "#"), or "". */
static void NameTags_InlineHex(const char[] name, char[] out, int maxlen)
{
	out[0] = '\0';
	int len = strlen(name);
	char code[8];
	for (int i = 0; i + 6 < len; i++)
	{
		if (name[i] != '#')
		{
			continue;
		}
		strcopy(code, 7, name[i + 1]);
		if (Titan_IsValidHex(code))
		{
			strcopy(out, maxlen, code);
			return;
		}
	}
}

/**
 * Turns each "#RRGGBB" code of a tag into a chat colour switch, in place (the
 * same length), as the legacy chat did (FormatName: ReplaceString "#" with
 * "\x07"): "#5773f1Bl#6a74eea#7374ecck Knight" is a blue fade. Runs after
 * Chat_StripColorBytes, which would take the switches out again.
 */
static void NameTags_ColorCodes(char[] tag)
{
	int len = strlen(tag);
	char code[8];
	for (int i = 0; i + 6 < len; i++)
	{
		if (tag[i] != '#')
		{
			continue;
		}
		strcopy(code, 7, tag[i + 1]);
		if (Titan_IsValidHex(code))
		{
			tag[i] = '\x07';
			i += 6;
		}
	}
}

/**
 * The words, colour and item ref of the tag in loadout slot `key`. The words
 * are the item name without "Limited Name Tag: ", "Name Tag: " and "*", with
 * its "#RRGGBB" codes as colour switches (NameTags_ColorCodes); the colour is
 * the item's `function`, else the first colour code of its name, else "".
 * False when the slot shows no tag.
 */
static bool NameTags_Read(int client, const char[] key, char[] text, int textLen, char[] color, int colorLen, char[] ref, int refLen)
{
	text[0] = '\0';
	color[0] = '\0';
	ref[0] = '\0';
	char path[64], tag[96], raw[32], fn[32];
	Format(path, sizeof(path), "loadout.slots.%s.name", key);
	if (!TitanAPI_GetString(client, path, tag, sizeof(tag)) || tag[0] == '\0' || StrEqual(tag, "None"))
	{
		return false;
	}
	Format(path, sizeof(path), "loadout.slots.%s.function", key);
	if (!TitanAPI_GetString(client, path, raw, sizeof(raw)))
	{
		raw[0] = '\0';
	}
	TrimString(raw);
	if (raw[0] == '#')
	{
		strcopy(fn, sizeof(fn), raw[1]);
	}
	else
	{
		strcopy(fn, sizeof(fn), raw);
	}
	if (strlen(fn) != 6 || !Titan_IsValidHex(fn))
	{
		NameTags_InlineHex(tag, fn, sizeof(fn));
	}
	ReplaceString(tag, sizeof(tag), "Limited Name Tag: ", "");
	ReplaceString(tag, sizeof(tag), "Name Tag: ", "");
	ReplaceString(tag, sizeof(tag), "*", "");
	ReplaceString(tag, sizeof(tag), "''", "'");
	Chat_StripColorBytes(tag);
	NameTags_ColorCodes(tag);
	TrimString(tag);
	if (tag[0] == '\0')
	{
		return false;
	}
	strcopy(text, textLen, tag);
	strcopy(color, colorLen, fn);
	Format(path, sizeof(path), "loadout.slots.%s.itemRef", key);
	TitanAPI_GetString(client, path, ref, refLen);
	return true;
}

/** Both tags of the player's current preset into the cache entry `c`. */
void NameTags_Load(int client, ChatCache c)
{
	char frontRef[48], backRef[48];
	NameTags_Read(client, "nametag", c.frontTag, sizeof(c.frontTag), c.frontTagColor, sizeof(c.frontTagColor), frontRef, sizeof(frontRef));
	NameTags_Read(client, "nametagpost", c.backTag, sizeof(c.backTag), c.backTagColor, sizeof(c.backTagColor), backRef, sizeof(backRef));
	// One item is never shown on both sides. The server never equips it twice,
	// but a "random" slot may have rolled the tag the other slot holds: the
	// rolled side gives way (the site does the same, services/inventory/name-tags.ts).
	if (frontRef[0] != '\0' && StrEqual(frontRef, backRef))
	{
		bool frontRandom;
		if (TitanAPI_GetBool(client, "loadout.slots.nametag.random", frontRandom) && frontRandom)
		{
			c.frontTag[0] = '\0';
			c.frontTagColor[0] = '\0';
		}
		else
		{
			c.backTag[0] = '\0';
			c.backTagColor[0] = '\0';
		}
	}
}

/**
 * Which tags fit NAME_TAG_ROOM with the player's name, counted in bytes. Both
 * when they fit; else the front tag alone; else the back tag alone; else none.
 * Each tag costs its length plus one space; colour switches count, as they
 * take room in the chat message too.
 */
static void NameTags_Fit(int client, bool &front, bool &back)
{
	front = false;
	back = false;
	char name[MAX_NAME_LENGTH];
	GetClientName(client, name, sizeof(name));
	int size = strlen(name);
	int frontSize = g_Cache[client].frontTag[0] != '\0' ? strlen(g_Cache[client].frontTag) + 1 : -1;
	int backSize = g_Cache[client].backTag[0] != '\0' ? strlen(g_Cache[client].backTag) + 1 : -1;
	if (frontSize > 0 && backSize > 0 && size + frontSize + backSize <= NAME_TAG_ROOM)
	{
		front = true;
		back = true;
	}
	else if (frontSize > 0 && size + frontSize <= NAME_TAG_ROOM)
	{
		front = true;
	}
	else if (backSize > 0 && size + backSize <= NAME_TAG_ROOM)
	{
		back = true;
	}
}

/**
 * The tags as Format_Name prints them: `front` is "<tag> " and `back` is
 * " <tag>" (then white again), each in the tag's colour; "" when left out.
 */
void NameTags_Format(int client, char[] front, int frontLen, char[] back, int backLen)
{
	front[0] = '\0';
	back[0] = '\0';
	bool showFront, showBack;
	NameTags_Fit(client, showFront, showBack);
	if (showFront)
	{
		Format(front, frontLen, "\x07%s%s ", g_Cache[client].frontTagColor[0] != '\0' ? g_Cache[client].frontTagColor : "FFFFFF",
			g_Cache[client].frontTag);
	}
	if (showBack)
	{
		Format(back, backLen, " \x07%s%s%s", g_Cache[client].backTagColor[0] != '\0' ? g_Cache[client].backTagColor : "FFFFFF",
			g_Cache[client].backTag, C_WHITE);
	}
}
