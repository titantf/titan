// titan-items: item previews (legacy titan/item/function/preview.sp).
// `/preview <item id>` previews from the cached backpack row when the player
// owns the item, else reads the item definition from GET /items/:itemRef
// (served locally by titan-api for 10 minutes); the inspect panel previews the selected
// item. Name tags/dyes and chat dyes are shown as chat lines with the player's
// equipped tag/dye; voice items play to the player only.

#define PREVIEW_LINE "The quick brown fox jumps over the lazy dog."
#define TEAM_RED_HEX "B8383B"
#define TEAM_BLU_HEX "5885A2"
#define PREVIEW_DESC_LEN 512  // SelectedItem.description
#define PREVIEW_DESC_CHAT 160 // description bytes shown in the one-line preview (#1149)

/** Item functions whose voice line has several variants (legacy: not previewable). */
static const char g_MultiVariant[][] = { "102", "750", "751", "752", "753", "1399", "1400", "1407", "1888", "1889", "2037" };

void Preview_Init()
{
	RegConsoleCmd("sm_pre", Command_PreviewItem, "Preview an item: sm_preview [item id or name]");
	RegConsoleCmd("sm_preview", Command_PreviewItem, "Preview an item: sm_preview [item id or name]");
}

public Action Command_PreviewItem(int client, int args)
{
	if (!Items_IsHuman(client))
	{
		return Plugin_Handled;
	}
	char ref[ITEM_ID_LEN];
	GetCmdArg(1, ref, sizeof(ref));
	TrimString(ref);
	if (args != 1 || !Preview_IsItemRef(ref))
	{
		// No id: the inspect panel of the backpack previews an item too.
		if (args < 1)
		{
			PrintToChat(client, "%s Pick an item here to preview it, or type its name: %s!preview boss%s.", CHAT_TAG, C_BLUE, C_WHITE);
		}
		Backpack_LeaveLoadout(client);
		Backpack_OpenTyped(client, args, View_All);
		return Plugin_Handled;
	}
	if (!g_bApi)
	{
		Items_Unavailable(client);
		return Plugin_Handled;
	}
	float startedAt = GetEngineTime();
	JSONObject row = InvCache_FindRow(client, "itemRef", ref);
	if (row != null)
	{
		// Your own copy: its panel, with Equip and Use, not only the text in chat.
		char id[ITEM_ID_LEN];
		row.GetString("inventoryId", id, sizeof(id));
		delete row;
		Backpack_LeaveLoadout(client);
		Inspect_Open(client, id);
		TitanPerf_Log("preview", "cache", startedAt);
		return Plugin_Handled;
	}
	char path[48];
	Format(path, sizeof(path), "/items/%s", ref);
	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(client));
	pack.WriteFloat(startedAt);
	// Item definitions change rarely: a 10-minute-old answer is served without a round trip.
	TitanAPI_Get(path, null, Preview_OnItem, pack, 3600, 0, 600);
	return Plugin_Handled;
}

/**
 * An item reference as the API takes it (InventoryItemRef): a legacy item id
 * (1-12 digits) or a StoreItem id (24 hex). Items made on the new site, such
 * as every Titanium variant granted there, only have the 24 hex id, and the
 * website's Preview button copies exactly that.
 */
static bool Preview_IsItemRef(const char[] ref)
{
	int len = strlen(ref);
	if (len == 0)
	{
		return false;
	}
	bool digits = len <= 12;
	bool hex = len == 24;
	for (int i = 0; i < len && (digits || hex); i++)
	{
		int c = CharToLower(ref[i]);
		digits = digits && IsCharNumeric(c);
		hex = hex && (IsCharNumeric(c) || (c >= 'a' && c <= 'f'));
	}
	return digits || hex;
}

public void Preview_OnItem(int status, JSON body, const char[] error, any data)
{
	DataPack pack = view_as<DataPack>(data);
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	float startedAt = pack.ReadFloat();
	delete pack;
	if (client == 0)
	{
		return;
	}
	TitanPerf_Log("preview", "api", startedAt);
	if (status == 404)
	{
		PrintToChat(client, "%s That item does not exist.", CHAT_TAG);
		return;
	}
	if (status != 200 || body == null)
	{
		Items_Unavailable(client);
		return;
	}
	Preview_FromJson(client, view_as<JSONObject>(body));
}

/** An item definition or backpack row: both carry type, function and name. */
static void Preview_FromJson(int client, JSONObject obj)
{
	char type[ITEM_TYPE_LEN];
	char itemFn[ITEM_FN_LEN];
	char name[ITEM_NAME_LEN];
	type[0] = '\0';
	itemFn[0] = '\0';
	name[0] = '\0';
	if (obj.HasKey("type"))
	{
		obj.GetString("type", type, sizeof(type));
	}
	if (obj.HasKey("function"))
	{
		obj.GetString("function", itemFn, sizeof(itemFn));
	}
	if (obj.HasKey("name"))
	{
		obj.GetString("name", name, sizeof(name));
	}
	char description[PREVIEW_DESC_LEN];
	description[0] = '\0';
	if (obj.HasKey("description"))
	{
		obj.GetString("description", description, sizeof(description));
	}
	Preview_Item(client, type, itemFn, name, description);
}

/** Preview of the item in the inspect panel: its description, else its type's text. */
void Preview_Show(int client)
{
	if (g_Selected[client].description[0] != '\0')
	{
		Preview_Item(client, g_Selected[client].type, g_Selected[client].itemFn, g_Selected[client].name, g_Selected[client].description);
	}
	else
	{
		Preview_Item(client, g_Selected[client].type, g_Selected[client].itemFn, g_Selected[client].name, g_Selected[client].explanation);
	}
}

/**
 * Items with no sound or look to show (consumables, passives, trails, badges,
 * emotes, miscellaneous) preview as "<name>: <what it does>" in chat (#1149),
 * cut at a word to fit one chat line. Only an item with no text at all says
 * there is no preview.
 */
static void Preview_Describe(int client, const char[] name, const char[] description)
{
	char text[PREVIEW_DESC_LEN];
	strcopy(text, sizeof(text), description);
	Titan_OneLine(text); // a multi-line description: one space per line break (#1257)
	if (text[0] == '\0')
	{
		PrintToChat(client, "%s No previews available.", CHAT_TAG);
		return;
	}
	if (strlen(text) > PREVIEW_DESC_CHAT)
	{
		int cut = PREVIEW_DESC_CHAT - 3;
		while (cut > 0 && text[cut] != ' ')
		{
			cut--;
		}
		if (cut == 0)
		{
			// One long word: cut before a UTF-8 lead byte, never inside a character.
			cut = PREVIEW_DESC_CHAT - 3;
			while (cut > 0 && (text[cut] & 0xC0) == 0x80)
			{
				cut--;
			}
		}
		text[cut] = '\0';
		StrCat(text, sizeof(text), "...");
	}
	PrintToChat(client, "%s %s: %s", CHAT_TAG, name, text);
}

/** Item functions are ids/names; never let one escape the sound directory. */
static bool Preview_IsSafeName(const char[] name)
{
	int len = strlen(name);
	if (len == 0 || len > 64)
	{
		return false;
	}
	for (int i = 0; i < len; i++)
	{
		int c = name[i];
		if (!(IsCharAlpha(c) || IsCharNumeric(c) || c == '_' || c == '-'))
		{
			return false;
		}
	}
	return true;
}

/** Play a preview sound to the player (Custom Item Sounds setting, #559). */
static void Preview_Sound(int client, const char[] sound)
{
	if (!g_bMute[client])
	{
		PrecacheSound(sound);
		EmitSoundToClient(client, sound);
		PrintToChat(client, "%s A preview has been played to you.", CHAT_TAG);
	}
	else if (g_bInstalled[client])
	{
		PrintToChat(client, "%sYou can't hear this yet: a content update is out. Get it in game with custom downloads allowed, or with Titan Launcher, then turn Custom Item Sounds on again at titan.tf/settings/game.", C_RED);
	}
	else
	{
		PrintToChat(client, "%sYou can't hear this because Custom Item Sounds are off. Turn them on at titan.tf/settings/game.", C_RED);
	}
}

/** "#RRGGBB" color codes of legacy names → chat color bytes. */
static void Preview_ChatColors(char[] text, int maxlen)
{
	ReplaceString(text, maxlen, "#", "\x07");
}

static void Preview_NameTag(int client, const char[] tagName, const char[] tagColor)
{
	char player[MAX_NAME_LENGTH];
	Titan_CleanClientName(client, player, sizeof(player));
	char tag[ITEM_NAME_LEN];
	strcopy(tag, sizeof(tag), tagName);
	ReplaceString(tag, sizeof(tag), "Limited Name Tag: ", "");
	ReplaceString(tag, sizeof(tag), "Name Tag: ", "");
	Preview_ChatColors(tag, sizeof(tag));
	char red[16];
	char blu[16];
	if (!Slots_NameDye(client, red, sizeof(red), blu, sizeof(blu)))
	{
		strcopy(red, sizeof(red), TEAM_RED_HEX);
		strcopy(blu, sizeof(blu), TEAM_BLU_HEX);
	}
	PrintToChat(client, "%s Team | Preview", C_WHITE);
	Titan_PrintNamed(client, "%s   RED | \x07%s%s \x07%s%s", C_GREY, tagColor, tag, red, player);
	Titan_PrintNamed(client, "%s   BLU | \x07%s%s \x07%s%s", C_GREY, tagColor, tag, blu, player);
	Titan_PrintNamed(client, "%s SPEC | \x07%s%s %s%s", C_GREY, tagColor, tag, C_WHITE, player);
}

/**
 * A Dead Tag or Spectator Tag in a chat line, between its stars as titan-chat draws it (#1535). False for a
 * blank item, which has no text to show yet.
 */
static bool Preview_StateTag(int client, bool dead, const char[] itemFn)
{
	if (strlen(itemFn) < 9 || itemFn[0] != '#' || itemFn[7] != '|')
	{
		return false;
	}
	char color[8], state[96], line[TITAN_CHAT_LINE_BYTES * 2];
	strcopy(color, 7, itemFn[1]);
	Titan_ChatState(dead, !dead, false, itemFn[8], color, state, sizeof(state));
	PrintToChat(client, "%sTeam | Preview", C_WHITE);
	if (!dead)
	{
		Preview_TaggedName(client, "FFFFFF", "FFFFFF", line, sizeof(line));
		Titan_PrintNamed(client, "%s SPEC | \x01%s%s", C_GREY, state, line);
		return true;
	}
	char red[16], blu[16];
	if (!Slots_NameDye(client, red, sizeof(red), blu, sizeof(blu)))
	{
		strcopy(red, sizeof(red), TEAM_RED_HEX);
		strcopy(blu, sizeof(blu), TEAM_BLU_HEX);
	}
	Preview_TaggedName(client, red, "FFFFFF", line, sizeof(line));
	Titan_PrintNamed(client, "%s   RED | \x01%s%s", C_GREY, state, line);
	Preview_TaggedName(client, blu, "FFFFFF", line, sizeof(line));
	Titan_PrintNamed(client, "%s   BLU | \x01%s%s", C_GREY, state, line);
	return true;
}

/** One preview line "<front tag> <name> <back tag>[ : chat]" with the worn name tags. */
static void Preview_TaggedName(int client, const char[] nameColor, const char[] chat, char[] out, int maxlen)
{
	char player[MAX_NAME_LENGTH];
	Titan_CleanClientName(client, player, sizeof(player));
	char front[ITEM_NAME_LEN];
	char frontColor[16];
	char back[ITEM_NAME_LEN];
	char backColor[16];
	Slots_NameTag(client, "nametag", front, sizeof(front), frontColor, sizeof(frontColor));
	Slots_NameTag(client, "nametagpost", back, sizeof(back), backColor, sizeof(backColor));
	Preview_ChatColors(front, sizeof(front));
	Preview_ChatColors(back, sizeof(back));
	Format(out, maxlen, "\x07%s%s", nameColor, player);
	if (front[0] != '\0')
	{
		Format(out, maxlen, "\x07%s%s %s", frontColor, front, out);
	}
	if (back[0] != '\0')
	{
		Format(out, maxlen, "%s \x07%s%s", out, backColor, back);
	}
	if (chat[0] != '\0')
	{
		Format(out, maxlen, "%s %s: \x07%s%s", out, C_WHITE, chat, PREVIEW_LINE);
	}
}

void Preview_Item(int client, const char[] type, const char[] itemFn, const char[] name, const char[] description)
{
	char sound[PLATFORM_MAX_PATH];
	char line[TITAN_CHAT_LINE_BYTES * 2];
	if (StrContains(type, "Name Tag") != -1)
	{
		Preview_NameTag(client, name, itemFn);
	}
	else if ((StrEqual(type, "Dead Tag") || StrEqual(type, "Spectator Tag"))
		&& Preview_StateTag(client, StrEqual(type, "Dead Tag"), itemFn))
	{
		return;
	}
	else if (StrContains(type, "Name Dye") != -1)
	{
		char parts[2][16];
		ExplodeString(itemFn, ",", parts, sizeof(parts), sizeof(parts[]));
		PrintToChat(client, "%sTeam | Preview", C_WHITE);
		Preview_TaggedName(client, parts[0], "", line, sizeof(line));
		Titan_PrintNamed(client, "%s  RED | %s", C_GREY, line);
		Preview_TaggedName(client, parts[1], "", line, sizeof(line));
		Titan_PrintNamed(client, "%s  BLU | %s", C_GREY, line);
	}
	else if (StrContains(type, "Chat Dye") != -1)
	{
		char red[16];
		char blu[16];
		if (!Slots_NameDye(client, red, sizeof(red), blu, sizeof(blu)))
		{
			strcopy(red, sizeof(red), TEAM_RED_HEX);
			strcopy(blu, sizeof(blu), TEAM_BLU_HEX);
		}
		PrintToChat(client, "%sTeam | Preview", C_WHITE);
		Preview_TaggedName(client, red, itemFn, line, sizeof(line));
		Titan_PrintNamed(client, "%s   RED | %s", C_GREY, line);
		Preview_TaggedName(client, blu, itemFn, line, sizeof(line));
		Titan_PrintNamed(client, "%s   BLU | %s", C_GREY, line);
		Preview_TaggedName(client, "FFFFFF", itemFn, line, sizeof(line));
		Titan_PrintNamed(client, "%s SPEC | %s", C_GREY, line);
	}
	else if (StrContains(type, "Battle Call") != -1 || StrContains(type, "Medic Cry") != -1)
	{
		if (StrEqual(itemFn, "82"))
		{
			Format(sound, sizeof(sound), "vo/halloween_merasmus/sf14_merasmus_minigame_duckhunt_bonusducks_0%d.mp3", GetRandomInt(1, 3));
			Preview_Sound(client, sound);
		}
		else if (StrEqual(itemFn, "1776"))
		{
			Format(sound, sizeof(sound), "vo/halloween_scream%d.mp3", GetRandomInt(1, 8));
			Preview_Sound(client, sound);
		}
		else if (StrEqual(itemFn, "101"))
		{
			Format(sound, sizeof(sound), "Titan2.1/Content/Items/7/101_%d.mp3", GetRandomInt(1, 2));
			Preview_Sound(client, sound);
		}
		else if (StrEqual(itemFn, "1405"))
		{
			Format(sound, sizeof(sound), "Titan2.1/Content/Items/7/1405_0%d.mp3", GetRandomInt(1, 4));
			Preview_Sound(client, sound);
		}
		else if (Preview_IsMultiVariant(itemFn))
		{
			PrintToChat(client, "%s This voiceline has multiple variants and cannot be previewed.", CHAT_TAG);
		}
		else if (Preview_IsSafeName(itemFn))
		{
			Format(sound, sizeof(sound), "Titan2.1/Content/Items/%s/%s.mp3", StrEqual(type, "Battle Call") ? "6" : "7", itemFn);
			Preview_Sound(client, sound);
		}
	}
	else if (StrEqual(type, "Mention Sound"))
	{
		if (Preview_IsSafeName(itemFn))
		{
			Format(sound, sizeof(sound), "Titan2.1/Content/Items/107/%s.mp3", itemFn);
			Preview_Sound(client, sound);
		}
	}
	else if (StrContains(type, "Taunt Reaction") != -1 && StrEqual(itemFn, "143"))
	{
		Preview_Describe(client, name, description); // Explosion: a blast, no sound file (#2277)
	}
	else if (StrContains(type, "Taunt Reaction") != -1 || StrContains(type, "Ubercharge Reaction") != -1 || StrContains(type, "REM") != -1)
	{
		if (Preview_IsSafeName(itemFn))
		{
			char dir[4];
			strcopy(dir, sizeof(dir), StrContains(type, "Taunt Reaction") != -1 ? "8" : (StrContains(type, "REM") != -1 ? "24" : "9"));
			Format(sound, sizeof(sound), "Titan2.1/Content/Items/%s/%s.mp3", dir, itemFn);
			Preview_Sound(client, sound);
		}
	}
	else if (StrContains(type, "Dispenser Theme") != -1)
	{
		PrintToChat(client, "%s The preview is too long to be played.", CHAT_TAG);
	}
	else if (StrContains(type, "Death Cry") != -1)
	{
		if (StrEqual(itemFn, "1395"))
		{
			PrintToChat(client, "%s This voiceline has multiple variants and cannot be previewed.", CHAT_TAG);
		}
		else if (Preview_IsSafeName(itemFn))
		{
			Format(sound, sizeof(sound), "Titan2.1/Content/Items/15/%s.mp3", itemFn);
			Preview_Sound(client, sound);
		}
	}
	else if (StrContains(type, "Trail") != -1 || StrContains(type, "Miscellaneous") != -1 || StrContains(type, "Consumable") != -1
		|| StrContains(type, "Passive") != -1 || StrContains(type, "Badge") != -1 || StrContains(type, "Emote") != -1
		|| StrContains(type, "AFK Sprite") != -1)
	{
		Preview_Describe(client, name, description);
	}
}

static bool Preview_IsMultiVariant(const char[] itemFn)
{
	for (int i = 0; i < sizeof(g_MultiVariant); i++)
	{
		if (StrEqual(itemFn, g_MultiVariant[i]))
		{
			return true;
		}
	}
	return false;
}
