// titan-items: loadout slots (keys of the contract's LOADOUT_SLOTS) and the
// per-player cache of the `loadout` snapshot section (legacy g_liItem).

#define SLOT_COUNT 76
#define MENU_SLOTS 114

/** Every slot key, the index used by the cache arrays. */
static const char g_SlotKeys[SLOT_COUNT][] =
{
	"badge", "nametag", "nametagpost", "namedye", "chatdye", "trail", "taunt", "ubercharge", "charge", "mediccry", "deathcry", "dispenser",
	"battlecall1", "battlecall2", "battlecall3", "battlecall4", "battlecall5", "battlecall6", "battlecall7", "battlecall8",
	"rem1", "rem2", "rem3", "rem4", "rem5", "rem6", "rem7", "rem8",
	"emote1", "emote2", "emote3", "emote4", "emote5", "emote6", "emote7", "emote8",
	"consumable1", "consumable2", "consumable3", "consumable4", "consumable5", "consumable6", "consumable7", "consumable8",
	"spray1", "spray2", "spray3", "spray4", "spray5", "spray6", "spray7", "spray8",
	"passivenametag1", "passivenametag2", "passivenametag3", "passivenametag4", "passivenametag5", "passivenametag6", "passivenametag7", "passivenametag8",
	// text items (include/titan/item-effects-data.inc TITAN_FX_SLOT_*)
	"prefixdivider", "hudtitle", "joinmessage", "jointeammessage", "leavemessage", "deathcard", "spectatortag", "deadtag",
	"chatbubble1", "chatbubble2", "chatbubble3", "chatbubble4", "chatbubble5", "chatbubble6", "chatbubble7", "chatbubble8"
};

/**
 * Loadout panel rows in legacy order (titan/item/loadout/menu.sp: 6 per page,
 * "" = padding row): "<slot key>|<label>|<inventory type filter>". The name
 * tag after the name joined page 1, so Trail and Dispenser Theme have their
 * own page, before the reactions and cries.
 */
static const char g_MenuSlots[MENU_SLOTS][] =
{
	"consumable1|Consumable 1|Consumable", "badge|Badge|Badge", "nametag|Name Tag|Name Tag", "nametagpost|Name Tag (after name)|Name Tag", "namedye|Name Dye|Name Dye", "chatdye|Chat Dye|Chat Dye",
	"trail|Trail|Trail", "dispenser|Dispenser Theme|Dispenser Theme", "", "", "", "",
	"taunt|Taunt Reaction|Taunt Reaction", "ubercharge|Ubercharge Reaction|Ubercharge Reaction", "charge|Charge Reaction|Charge Reaction", "mediccry|Medic Call|Medic Cry", "deathcry|Death Cry|Death Cry", "",
	"battlecall1|Battle Cry 1|Battle Call", "battlecall2|Battle Cry 2|Battle Call", "battlecall3|Battle Cry 3|Battle Call", "battlecall4|Battle Cry 4|Battle Call", "battlecall5|Battle Cry 5|Battle Call", "battlecall6|Battle Cry 6|Battle Call",
	"battlecall7|Battle Cry 7|Battle Call", "battlecall8|Battle Cry 8|Battle Call", "", "", "", "",
	"rem1|REM 1|REM", "rem2|REM 2|REM", "rem3|REM 3|REM", "rem4|REM 4|REM", "rem5|REM 5|REM", "rem6|REM 6|REM",
	"rem7|REM 7|REM", "rem8|REM 8|REM", "", "", "", "",
	"emote1|Emote 1|Emote", "emote2|Emote 2|Emote", "emote3|Emote 3|Emote", "emote4|Emote 4|Emote", "emote5|Emote 5|Emote", "emote6|Emote 6|Emote",
	"emote7|Emote 7|Emote", "emote8|Emote 8|Emote", "", "", "", "",
	"consumable1|Consumable 1|Consumable", "consumable2|Consumable 2|Consumable", "consumable3|Consumable 3|Consumable", "consumable4|Consumable 4|Consumable", "consumable5|Consumable 5|Consumable", "consumable6|Consumable 6|Consumable",
	"consumable7|Consumable 7|Consumable", "consumable8|Consumable 8|Consumable", "", "", "", "",
	"spray1|Spray 1|Emote", "spray2|Spray 2|Emote", "spray3|Spray 3|Emote", "spray4|Spray 4|Emote", "spray5|Spray 5|Emote", "spray6|Spray 6|Emote",
	"spray7|Spray 7|Emote", "spray8|Spray 8|Emote", "", "", "", "",
	"passivenametag1|Passive Name Tag 1|Name Tag", "passivenametag2|Passive Name Tag 2|Name Tag", "passivenametag3|Passive Name Tag 3|Name Tag", "passivenametag4|Passive Name Tag 4|Name Tag", "passivenametag5|Passive Name Tag 5|Name Tag", "passivenametag6|Passive Name Tag 6|Name Tag",
	"passivenametag7|Passive Name Tag 7|Name Tag", "passivenametag8|Passive Name Tag 8|Name Tag", "", "", "", "",
	"prefixdivider|Prefix Divider|Prefix Divider", "hudtitle|Hud Title|Hud Title", "joinmessage|Join Message|Join Message", "jointeammessage|Join Team Message|Join Team Message", "leavemessage|Leave Message|Leave Message", "deathcard|Death Card|Death Card",
	"spectatortag|Spectator Tag|Spectator Tag", "deadtag|*DEAD* Tag|Dead Tag", "", "", "", "",
	"chatbubble1|Chat Bubble 1|Chat Bubble", "chatbubble2|Chat Bubble 2|Chat Bubble", "chatbubble3|Chat Bubble 3|Chat Bubble", "chatbubble4|Chat Bubble 4|Chat Bubble", "chatbubble5|Chat Bubble 5|Chat Bubble", "chatbubble6|Chat Bubble 6|Chat Bubble",
	"chatbubble7|Chat Bubble 7|Chat Bubble", "chatbubble8|Chat Bubble 8|Chat Bubble", "", "", "", ""
};

int g_iPreset[MAXPLAYERS + 1];
bool g_bSlotFilled[MAXPLAYERS + 1][SLOT_COUNT];
bool g_bSlotRandom[MAXPLAYERS + 1][SLOT_COUNT];
char g_sSlotRef[MAXPLAYERS + 1][SLOT_COUNT][ITEM_ID_LEN];
char g_sSlotName[MAXPLAYERS + 1][SLOT_COUNT][ITEM_NAME_LEN];
char g_sSlotQuality[MAXPLAYERS + 1][SLOT_COUNT][32];
char g_sSlotFunction[MAXPLAYERS + 1][SLOT_COUNT][ITEM_FN_LEN];

/* Viewer settings used by previews and item messages (`settings` section). */
bool g_bMute[MAXPLAYERS + 1];
bool g_bInstalled[MAXPLAYERS + 1];
bool g_bItemNotifications[MAXPLAYERS + 1];

int Slots_IndexOf(const char[] key)
{
	for (int i = 0; i < SLOT_COUNT; i++)
	{
		if (StrEqual(g_SlotKeys[i], key))
		{
			return i;
		}
	}
	return -1;
}

int Slots_MenuCount()
{
	return MENU_SLOTS;
}

/** Row `row` of the loadout panel; false for a padding row. */
bool Slots_MenuRow(int row, char[] key, int keyLen, char[] label, int labelLen, char[] filter, int filterLen)
{
	if (row < 0 || row >= MENU_SLOTS || g_MenuSlots[row][0] == '\0')
	{
		return false;
	}
	char parts[3][64];
	ExplodeString(g_MenuSlots[row], "|", parts, sizeof(parts), sizeof(parts[]));
	strcopy(key, keyLen, parts[0]);
	strcopy(label, labelLen, parts[1]);
	strcopy(filter, filterLen, parts[2]);
	return true;
}

void Slots_Reset(int client)
{
	g_iPreset[client] = 0;
	g_bMute[client] = false;
	g_bInstalled[client] = false;
	g_bItemNotifications[client] = true;
	for (int i = 0; i < SLOT_COUNT; i++)
	{
		g_bSlotFilled[client][i] = false;
		g_bSlotRandom[client][i] = false;
		g_sSlotRef[client][i][0] = '\0';
		g_sSlotName[client][i][0] = '\0';
		g_sSlotQuality[client][i][0] = '\0';
		g_sSlotFunction[client][i][0] = '\0';
	}
}

static bool Slots_Setting(int client, const char[] key, bool fallback)
{
	int value;
	return TitanAPI_GetSetting(client, key, value) ? value != 0 : fallback;
}

/** Cache the loadout section (legacy T_Loadouts / Client_EquipLoadout). */
void Slots_Load(int client)
{
	if (!g_bApi || !Items_IsHuman(client))
	{
		return;
	}
	Slots_Reset(client);
	int preset;
	if (TitanAPI_GetInt(client, "loadout.preset", preset) && preset >= 0 && preset < LOADOUT_PRESETS)
	{
		g_iPreset[client] = preset;
	}
	g_bMute[client] = Slots_Setting(client, "mute", false);
	g_bInstalled[client] = Slots_Setting(client, "installed", false);
	g_bItemNotifications[client] = Slots_Setting(client, "itemNotifications", true);

	char path[96];
	for (int i = 0; i < SLOT_COUNT; i++)
	{
		Format(path, sizeof(path), "loadout.slots.%s.random", g_SlotKeys[i]);
		bool random;
		bool present = TitanAPI_GetBool(client, path, random);
		Format(path, sizeof(path), "loadout.slots.%s.name", g_SlotKeys[i]);
		TitanAPI_GetString(client, path, g_sSlotName[client][i], ITEM_NAME_LEN);
		if (!present && g_sSlotName[client][i][0] == '\0')
		{
			continue;
		}
		g_bSlotRandom[client][i] = random;
		g_bSlotFilled[client][i] = g_sSlotName[client][i][0] != '\0';
		Format(path, sizeof(path), "loadout.slots.%s.quality", g_SlotKeys[i]);
		TitanAPI_GetString(client, path, g_sSlotQuality[client][i], 32);
		Format(path, sizeof(path), "loadout.slots.%s.itemRef", g_SlotKeys[i]);
		TitanAPI_GetString(client, path, g_sSlotRef[client][i], ITEM_ID_LEN);
		Format(path, sizeof(path), "loadout.slots.%s.function", g_SlotKeys[i]);
		TitanAPI_GetString(client, path, g_sSlotFunction[client][i], ITEM_FN_LEN);
	}
}

/**
 * Display form of the name tag in slot `key`: "nametag" (before the name) or
 * "nametagpost" (after it). The slot decides the side, as in titan-chat
 * (nametags.sp); the same item is never shown in both.
 */
void Slots_NameTag(int client, const char[] key, char[] tag, int maxlen, char[] color, int colorLen)
{
	int i = Slots_IndexOf(key);
	tag[0] = '\0';
	color[0] = '\0';
	if (i < 0 || !g_bSlotFilled[client][i])
	{
		return;
	}
	// One item never shows on both sides: when a "random" slot rolled the tag
	// the other slot holds, the rolled side gives way.
	bool isFront = StrEqual(key, "nametag");
	int other = isFront ? Slots_IndexOf("nametagpost") : Slots_IndexOf("nametag");
	if (other >= 0 && g_bSlotFilled[client][other] && g_sSlotRef[client][i][0] != '\0'
		&& StrEqual(g_sSlotRef[client][i], g_sSlotRef[client][other]))
	{
		bool frontRandom = isFront ? g_bSlotRandom[client][i] : g_bSlotRandom[client][other];
		if (isFront == frontRandom)
		{
			return;
		}
	}
	strcopy(tag, maxlen, g_sSlotName[client][i]);
	ReplaceString(tag, maxlen, "Limited Name Tag: ", "");
	ReplaceString(tag, maxlen, "Name Tag: ", "");
	ReplaceString(tag, maxlen, "*", "");
	ReplaceString(tag, maxlen, "''", "'");
	if (strlen(g_sSlotFunction[client][i]) == 6 && Titan_IsValidHex(g_sSlotFunction[client][i]))
	{
		strcopy(color, colorLen, g_sSlotFunction[client][i]);
	}
	else
	{
		strcopy(color, colorLen, "FFFFFF");
	}
}

/** Name dye colors "<red>,<blu>" (legacy g_sNameDye_Red/Blue); false when none. */
bool Slots_NameDye(int client, char[] red, int redLen, char[] blu, int bluLen)
{
	int i = Slots_IndexOf("namedye");
	if (i < 0 || !g_bSlotFilled[client][i] || g_sSlotFunction[client][i][0] == '\0')
	{
		return false;
	}
	char parts[2][16];
	ExplodeString(g_sSlotFunction[client][i], ",", parts, sizeof(parts), sizeof(parts[]));
	strcopy(red, redLen, parts[0]);
	strcopy(blu, bluLen, parts[1]);
	return true;
}
