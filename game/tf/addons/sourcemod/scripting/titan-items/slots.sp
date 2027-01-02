// titan-items: loadout slots (keys of the contract's LOADOUT_SLOTS) and the
// per-player cache of the `loadout` snapshot section (legacy g_liItem).

/** Room for the slots: the built-in ones, then those the API adds (#234). */
#define SLOT_COUNT 112
#define BUILTIN_SLOTS 85
#define MENU_SLOTS 114
#define SLOT_LABEL_LEN 48

/** Slot keys this plugin knows by itself, in the order of the cache arrays. */
static const char g_BuiltinSlots[BUILTIN_SLOTS][] =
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
	"chatbubble1", "chatbubble2", "chatbubble3", "chatbubble4", "chatbubble5", "chatbubble6", "chatbubble7", "chatbubble8",
	// the title shown in chat and the level HUD (#945, slot 77), spawn music (#305, slot 78),
	// the title above the Engineer's buildings (#1346, slot 79, titan-hud),
	// the message on the owner's gravestone (#255, slot 80, titan-hud),
	// upgrade station music (#1448, slot 81), how your own body and those of
	// the players you kill look (#1485, slots 82 and 83, titan-cosmetics)
	"title", "spawnmusic", "buildingtitle", "gravestone", "upgrademusic", "ragdoll", "killragdoll",
	"afksprite", // over your head while you are AFK (#1435, titan-effects)
	"medal" // the level medal on your chest (#204, titan-cosmetics)
};

/**
 * Loadout panel rows in legacy order (titan/item/loadout/menu.sp: 6 per page,
 * "" = padding row): "<slot key>|<label>|<inventory type filter>". The name
 * tag after the name joined page 1, so Trail and Dispenser Music have their
 * own page, before the reactions and cries. The title (#945), Spawn Music
 * (#305), the Building Title (#1346) and Upgrade Station Music (#1448) share
 * that page. The first row is no slot: it opens the weapons of titan-robotweapons
 * (SLOTS_WEAPONS, #1851); "-" is no item type. A slot of a newer item type is
 * not added here: the API sends it and it follows on a page of its own (#234).
 * Only the Backbling comes right after the cosmetics, as on titan.tf (#7004).
 */
#define SLOTS_WEAPONS "weapons"
static const char g_MenuSlots[MENU_SLOTS][] =
{
	"weapons|Weapons|-", "badge|Badge|Badge", "nametag|Name Tag|Name Tag", "nametagpost|Name Tag (after name)|Name Tag", "namedye|Name Paint|Name Dye", "chatdye|Chat Paint|Chat Dye",
	"trail|Trail|Trail", "dispenser|Dispenser Music|Dispenser Theme", "title|Title|Player Title", "spawnmusic|Spawn Music|Spawn Music", "buildingtitle|Building Title|Building Title", "upgrademusic|Upgrade Station Music|Upgrade Station Music",
	"taunt|Taunt Music|Taunt Reaction", "ubercharge|Ubercharge Music|Ubercharge Reaction", "charge|Charge Reaction|Charge Reaction", "mediccry|Medic Call|Medic Cry", "deathcry|Death Cry|Death Cry", "afksprite|AFK Sprite|AFK Sprite",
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
	"spectatortag|Spectator Tag|Spectator Tag", "deadtag|*DEAD* Tag|Dead Tag", "gravestone|Gravestone Message|Gravestone Message", "ragdoll|Death Ragdoll (you)|Death Ragdoll", "killragdoll|Death Ragdoll (kills)|Death Ragdoll", "medal|Medal|Medal",
	"chatbubble1|Chat Bubble 1|Chat Bubble", "chatbubble2|Chat Bubble 2|Chat Bubble", "chatbubble3|Chat Bubble 3|Chat Bubble", "chatbubble4|Chat Bubble 4|Chat Bubble", "chatbubble5|Chat Bubble 5|Chat Bubble", "chatbubble6|Chat Bubble 6|Chat Bubble",
	"chatbubble7|Chat Bubble 7|Chat Bubble", "chatbubble8|Chat Bubble 8|Chat Bubble", "", "", "", ""
};

/** A slot of the API's list this plugin does not know by itself (categories.sp). */
enum struct ExtraSlot
{
	char key[SLOT_KEY_LEN];
	char label[SLOT_LABEL_LEN];
	char type[ITEM_TYPE_LEN];
	bool isText; // its function is the owner's effective text, like the TITAN_FX_SLOT_* ones
}

/** Key of every slot in use, the index used by the cache arrays. */
static char g_SlotKeys[SLOT_COUNT][SLOT_KEY_LEN];
static int g_iSlots;
static ArrayList g_ExtraSlots; // ExtraSlot, of the slots from BUILTIN_SLOTS on
static int g_iBackblingRow = -1; // its row without the move, -1 while the API has no such slot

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

void Slots_Init()
{
	g_ExtraSlots = new ArrayList(sizeof(ExtraSlot));
	for (int i = 0; i < BUILTIN_SLOTS; i++)
	{
		strcopy(g_SlotKeys[i], SLOT_KEY_LEN, g_BuiltinSlots[i]);
	}
	g_iSlots = BUILTIN_SLOTS;
}

bool Slots_IsBuiltin(const char[] key)
{
	int i = Slots_IndexOf(key);
	return i >= 0 && i < BUILTIN_SLOTS;
}

/** The slots the API knows and this plugin does not (ExtraSlot rows, copied). */
void Slots_SetExtra(ArrayList extra)
{
	ExtraSlot slot;
	int count = extra.Length;
	if (count > SLOT_COUNT - BUILTIN_SLOTS)
	{
		LogError("%d more loadout slots than titan-items can hold (SLOT_COUNT)", count - (SLOT_COUNT - BUILTIN_SLOTS));
		count = SLOT_COUNT - BUILTIN_SLOTS;
	}
	bool same = count == g_ExtraSlots.Length;
	g_ExtraSlots.Clear();
	for (int i = 0; i < count; i++)
	{
		extra.GetArray(i, slot);
		g_ExtraSlots.PushArray(slot);
		same = same && StrEqual(g_SlotKeys[BUILTIN_SLOTS + i], slot.key);
		strcopy(g_SlotKeys[BUILTIN_SLOTS + i], SLOT_KEY_LEN, slot.key);
	}
	g_iSlots = BUILTIN_SLOTS + count;
	int backbling = Slots_IndexOf("backbling");
	g_iBackblingRow = backbling < 0 ? -1 : MENU_SLOTS + backbling - BUILTIN_SLOTS;
	if (same)
	{
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_bApi && Items_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Slots_Load(client); // the cache arrays follow the new keys
		}
	}
}

int Slots_IndexOf(const char[] key)
{
	for (int i = 0; i < g_iSlots; i++)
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
	return MENU_SLOTS + g_iSlots - BUILTIN_SLOTS;
}

/** What stands at `place` of the loadout panel; false for a padding row. */
bool Slots_MenuRow(int place, char[] key, int keyLen, char[] label, int labelLen, char[] filter, int filterLen)
{
	int row = LoadoutFind_Row(place, g_iBackblingRow);
	if (row >= MENU_SLOTS && row < Slots_MenuCount())
	{
		ExtraSlot slot;
		g_ExtraSlots.GetArray(row - MENU_SLOTS, slot);
		strcopy(key, keyLen, slot.key);
		strcopy(label, labelLen, slot.label);
		strcopy(filter, filterLen, slot.type);
		return true;
	}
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

/** Slots in use: the built-in ones and those of the API. */
int Slots_Count()
{
	return g_iSlots;
}

/** Label and item type of a slot (or of SLOTS_WEAPONS); false when no row has the key. */
bool Slots_MenuRowOf(const char[] key, char[] label, int labelLen, char[] filter, int filterLen)
{
	char found[SLOT_KEY_LEN];
	for (int row = 0; row < Slots_MenuCount(); row++)
	{
		if (Slots_MenuRow(row, found, sizeof(found), label, labelLen, filter, filterLen) && StrEqual(found, key))
		{
			return true;
		}
	}
	return false;
}

/**
 * The one loadout slot an item type fits ("" when it fits several or none):
 * where items.equip without a slot puts it, so it can be shown at once.
 */
void Slots_SingleSlotOf(const char[] type, char[] slot, int maxlen)
{
	slot[0] = '\0';
	char key[SLOT_KEY_LEN], label[SLOT_LABEL_LEN], filter[ITEM_TYPE_LEN];
	for (int row = 0; row < Slots_MenuCount(); row++)
	{
		if (!Slots_MenuRow(row, key, sizeof(key), label, sizeof(label), filter, sizeof(filter)) || !StrEqual(filter, type))
		{
			continue;
		}
		if (slot[0] != '\0' && !StrEqual(slot, key))
		{
			slot[0] = '\0'; // several slots: the server picks one
			return;
		}
		strcopy(slot, maxlen, key);
	}
}

/** A level medal is worn on your chest (#204). Every other medal only fits the Badge slot (#769). */
bool Slots_IsLevelMedal(const char[] itemFn)
{
	return StrContains(itemFn, "medal:career-") == 0 || StrContains(itemFn, "medal:prestige-") == 0;
}

/** Some loadout slot takes this item type. */
bool Slots_TypeFits(const char[] type)
{
	char key[SLOT_KEY_LEN], label[SLOT_LABEL_LEN], filter[ITEM_TYPE_LEN];
	for (int row = 0; row < Slots_MenuCount(); row++)
	{
		if (Slots_MenuRow(row, key, sizeof(key), label, sizeof(label), filter, sizeof(filter)) && StrEqual(filter, type))
		{
			return true;
		}
	}
	return false;
}

/** The slot the player chose this item for (not a random roll), or "" when none. */
void Slots_FindByRef(int client, const char[] itemRef, char[] slot, int maxlen)
{
	slot[0] = '\0';
	if (itemRef[0] == '\0')
	{
		return;
	}
	for (int i = 0; i < g_iSlots; i++)
	{
		if (g_bSlotFilled[client][i] && !g_bSlotRandom[client][i] && StrEqual(g_sSlotRef[client][i], itemRef))
		{
			strcopy(slot, maxlen, g_SlotKeys[i]);
			return;
		}
	}
}

/** Text items (TITAN_FX_SLOT_*): the slot carries the owner's effective text, not the raw function. */
bool Slots_IsTextSlot(const char[] key)
{
	int i = Slots_IndexOf(key);
	if (i >= BUILTIN_SLOTS)
	{
		ExtraSlot slot;
		g_ExtraSlots.GetArray(i - BUILTIN_SLOTS, slot);
		return slot.isText;
	}
	return i >= 0 && i >= Slots_IndexOf("prefixdivider");
}

/**
 * Optimistic local write of one slot (TitanAPI_PatchLocal, then the cache
 * arrays): the panel shows the change before the server applies it. The
 * refreshed `loadout` section replaces it. random + empty name = "[↻]".
 * `unusualName`: the effect of an Unusual copy (#1724), the name stays plain.
 */
void Slots_Patch(int client, const char[] key, bool random, const char[] name, const char[] quality,
	const char[] itemRef, const char[] itemFn, const char[] type, bool load = true, const char[] unusualName = "")
{
	if (!g_bApi || Slots_IndexOf(key) < 0)
	{
		return;
	}
	JSONObject slot = new JSONObject();
	slot.SetBool("random", random);
	slot.SetString("name", name);
	slot.SetString("quality", quality);
	slot.SetString("itemRef", itemRef);
	slot.SetString("function", itemFn);
	slot.SetString("type", type);
	if (unusualName[0] != '\0')
	{
		slot.SetString("unusualName", unusualName);
	}
	char path[64];
	Format(path, sizeof(path), "loadout.slots.%s", key);
	TitanAPI_PatchLocal(client, path, slot);
	delete slot;
	if (load)
	{
		Slots_Load(client);
	}
}

/** Optimistic "unequip all" of the active preset: every slot shown empty. */
void Slots_ClearAll(int client)
{
	for (int i = 0; i < g_iSlots; i++)
	{
		if (g_bSlotFilled[client][i] || g_bSlotRandom[client][i])
		{
			Slots_Patch(client, g_SlotKeys[i], false, "", "", "", "", "", false);
		}
	}
	Slots_Load(client);
}

/** Snapshot of one slot, for a rollback of an optimistic write. */
enum struct SlotContent
{
	bool random;
	char name[ITEM_NAME_LEN];
	char quality[32];
	char itemRef[ITEM_ID_LEN];
	char itemFn[ITEM_FN_LEN];
	char type[ITEM_TYPE_LEN];
}

void Slots_Read(int client, const char[] key, SlotContent content)
{
	content.random = false;
	content.name[0] = '\0';
	content.quality[0] = '\0';
	content.itemRef[0] = '\0';
	content.itemFn[0] = '\0';
	content.type[0] = '\0';
	int i = Slots_IndexOf(key);
	if (i < 0 || (!g_bSlotFilled[client][i] && !g_bSlotRandom[client][i]))
	{
		return;
	}
	content.random = g_bSlotRandom[client][i];
	strcopy(content.name, sizeof(content.name), g_sSlotName[client][i]);
	strcopy(content.quality, sizeof(content.quality), g_sSlotQuality[client][i]);
	strcopy(content.itemRef, sizeof(content.itemRef), g_sSlotRef[client][i]);
	strcopy(content.itemFn, sizeof(content.itemFn), g_sSlotFunction[client][i]);
	if (!g_bApi)
	{
		return;
	}
	char path[64];
	Format(path, sizeof(path), "loadout.slots.%s.type", key);
	TitanAPI_GetString(client, path, content.type, sizeof(content.type));
}

/** Holds some slot this item (chosen or rolled). */
bool Slots_HoldsRef(int client, const char[] itemRef)
{
	for (int i = 0; i < g_iSlots && itemRef[0] != '\0'; i++)
	{
		if (g_bSlotFilled[client][i] && StrEqual(g_sSlotRef[client][i], itemRef))
		{
			return true;
		}
	}
	return false;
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
	if (TitanAPI_GetInt(client, "loadout.preset", preset) && preset >= 0 && preset <= LOADOUT_PRESET_MAX)
	{
		g_iPreset[client] = preset;
	}
	g_bMute[client] = Slots_Setting(client, "mute", false);
	g_bInstalled[client] = Slots_Setting(client, "installed", false);
	g_bItemNotifications[client] = Slots_Setting(client, "itemNotifications", true);

	char path[96];
	for (int i = 0; i < g_iSlots; i++)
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
