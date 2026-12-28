// titan-items: the item types ("categories") of the backpack (#234). GET
// /item-categories sends every type of the website's list with the name and
// the line players read, the commands that open the backpack on it and the
// loadout slots it is worn in. The type list, those commands and the slots
// this plugin does not know (slots.sp) come from there, so a new item type
// needs no change here. The built-in lists serve until the API has answered:
// a start while it is down and with no cached answer.

#define CATEGORY_LEN 48
#define CATEGORY_COMMAND_LEN 32
#define CATEGORIES_PATH "/item-categories"
/** The list only changes with a release; an outage is bridged with the last one. */
#define CATEGORIES_CACHE_SECONDS 86400
#define CATEGORIES_FRESH_SECONDS 300

enum struct ItemCategory
{
	char type[CATEGORY_LEN];   // stored item type ("Battle Call")
	char name[CATEGORY_LEN];   // what players read ("Battle Cry")
	char label[CATEGORY_LEN];  // its line in the type list ("Battle Cries")
}

/**
 * Shortcut commands that open one type of the backpack (legacy
 * Command_LoadoutFilter_*): command, the type's name players see (the command
 * docs read it, scripts/game/docs-gen.ts), stored type (#846). A command of a
 * newer type only stands in @hype/contracts/item-type-menu.
 */
static const char g_TypeCommands[][][] =
{
	{ "sm_misc", "Miscellaneous", "Miscellaneous" }, { "sm_miscellaneous", "Miscellaneous", "Miscellaneous" },
	{ "sm_passive", "Passive", "Passive" }, { "sm_consumables", "Consumable", "Consumable" },
	{ "sm_emotes", "Emote", "Emote" }, { "sm_em", "Emote", "Emote" }, { "sm_emote", "Emote", "Emote" },
	{ "sm_bad", "Badge", "Badge" }, { "sm_badge", "Badge", "Badge" }, { "sm_badges", "Badge", "Badge" },
	{ "sm_nt", "Name Tag", "Name Tag" }, { "sm_nd", "Name Paint", "Name Dye" }, { "sm_cd", "Chat Paint", "Chat Dye" },
	{ "sm_bca", "Battle Cry", "Battle Call" }, { "sm_mc", "Medic Call", "Medic Cry" },
	{ "sm_ur", "Ubercharge Music", "Ubercharge Reaction" }, { "sm_dc", "Death Cry", "Death Cry" },
	{ "sm_trail", "Trail", "Trail" }, { "sm_trails", "Trail", "Trail" }, { "sm_rem", "REM", "REM" }, { "sm_rems", "REM", "REM" },
	{ "sm_dt", "Dispenser Music", "Dispenser Theme" }, { "sm_cr", "Charge Reaction", "Charge Reaction" },
	{ "sm_wep", "Weapon", "Weapon" }, { "sm_allbubbles", "Chat Bubble", "Chat Bubble" }
};

/** The type list until the API has sent one: stored type, line. */
static const char g_TypeFilters[][][] =
{
	{ "Miscellaneous", "Miscellaneous" }, { "Passive", "Passive" }, { "Consumable", "Consumables" },
	{ "Emote", "Emotes" }, { "Badge", "Badge" }, { "Name Tag", "Name Tags" }, { "Name Dye", "Name Paints" },
	{ "Chat Dye", "Chat Paints" }, { "Battle Call", "Battle Cries" }, { "Medic Cry", "Medic Calls" },
	{ "Taunt Reaction", "Taunt Music" }, { "Ubercharge Reaction", "Ubercharge Music" },
	{ "Death Cry", "Death Cries" }, { "Trail", "Trails" }, { "REM", "Round End Music" },
	{ "Dispenser Theme", "Dispenser Music" }, { "Spawn Music", "Spawn Music" }, { "Upgrade Station Music", "Upgrade Station Music" }, { "Say Sound", "Say Sounds" }, { "Taunt", "Taunts" }, { "Charge Reaction", "Charge Reaction" },
	{ "Weapon", "Weapon" }, { "Prefix Divider", "Prefix Dividers" }, { "Hud Title", "Hud Titles" }, { "Join Message", "Join Messages" },
	{ "Join Team Message", "Join Team Messages" }, { "Leave Message", "Leave Messages" }, { "Death Card", "Death Cards" }, { "Gravestone Message", "Gravestone Messages" },
	{ "Spectator Tag", "Spectator Tags" }, { "Dead Tag", "*DEAD* Tags" }, { "Chat Bubble", "Chat Bubbles" }, { "Building Title", "Building Titles" }, { "Death Ragdoll", "Death Ragdolls" },
	{ "AFK Sprite", "AFK Sprites" }
};

static ArrayList s_Categories; // ItemCategory
static StringMap s_Commands;   // "sm_em" -> stored type, the commands this plugin registered
static bool s_bFromApi;        // false while the built-in list serves

void Categories_Init()
{
	s_Categories = new ArrayList(sizeof(ItemCategory));
	s_Commands = new StringMap();
	ItemCategory category;
	for (int i = 0; i < sizeof(g_TypeFilters); i++)
	{
		strcopy(category.type, sizeof(category.type), g_TypeFilters[i][0]);
		TitanItems_TypeName(category.type, category.name, sizeof(category.name));
		strcopy(category.label, sizeof(category.label), g_TypeFilters[i][1]);
		s_Categories.PushArray(category);
	}
	for (int i = 0; i < sizeof(g_TypeCommands); i++)
	{
		s_Commands.SetString(g_TypeCommands[i][0], g_TypeCommands[i][2]);
		RegConsoleCmd(g_TypeCommands[i][0], Command_TypeShortcut, "Backpack items of one type");
	}
	AddCommandListener(Listener_Trail, "sm_trail");
	AddCommandListener(Listener_Trail, "sm_trails");
}

/** Map start and API start: read the list (from titan-api's store when it is young). */
void Categories_Fetch()
{
	if (g_bApi && TitanAPI_GetState() != TitanApi_Starting)
	{
		TitanAPI_Get(CATEGORIES_PATH, null, Categories_OnList, 0, CATEGORIES_CACHE_SECONDS, 0, CATEGORIES_FRESH_SECONDS);
	}
}

/** The API is (back) up: only a server that never got the list asks again. */
void Categories_OnBootstrap()
{
	if (!s_bFromApi)
	{
		Categories_Fetch();
	}
}

/** The name players read for a stored type ("Battle Call" -> "Battle Cry"). */
void Categories_Name(const char[] type, char[] out, int maxlen)
{
	ItemCategory category;
	for (int i = 0; i < s_Categories.Length; i++)
	{
		s_Categories.GetArray(i, category);
		if (StrEqual(category.type, type))
		{
			strcopy(out, maxlen, category.name);
			return;
		}
	}
	TitanItems_TypeName(type, out, maxlen);
}

/** One row per type: the stored type as info, its line as text. */
void Categories_AddItems(Menu menu)
{
	ItemCategory category;
	for (int i = 0; i < s_Categories.Length; i++)
	{
		s_Categories.GetArray(i, category);
		menu.AddItem(category.type, category.label);
	}
}

/** Trails Chroma has these two as well: a player gets the backpack only. */
public Action Listener_Trail(int client, const char[] command, int args)
{
	if (!Items_IsHuman(client))
	{
		return Plugin_Continue;
	}
	Command_TypeShortcut(client, args);
	return Plugin_Stop;
}

public Action Command_TypeShortcut(int client, int args)
{
	if (!Items_IsHuman(client))
	{
		return Plugin_Handled;
	}
	char command[CATEGORY_COMMAND_LEN], type[CATEGORY_LEN];
	GetCmdArg(0, command, sizeof(command));
	for (int i = 0; command[i] != '\0'; i++)
	{
		command[i] = CharToLower(command[i]);
	}
	if (s_Commands.GetString(command, type, sizeof(type)))
	{
		Backpack_LeaveLoadout(client);
		Backpack_OpenTyped(client, args, View_Type, type); // "!emotes dance"
	}
	return Plugin_Handled;
}

public void Categories_OnList(int status, JSON body, const char[] error, any data)
{
	if (status != 200 || body == null)
	{
		return; // the list we have serves; the next map asks again
	}
	JSONObject answer = view_as<JSONObject>(body);
	if (!answer.HasKey("categories"))
	{
		return;
	}
	JSONArray rows = view_as<JSONArray>(answer.Get("categories"));
	if (rows == null)
	{
		return;
	}
	ArrayList list = new ArrayList(sizeof(ItemCategory));
	ArrayList extra = new ArrayList(sizeof(ExtraSlot));
	ItemCategory category;
	for (int i = 0; i < rows.Length; i++)
	{
		JSONObject row = view_as<JSONObject>(rows.Get(i));
		if (row == null)
		{
			continue;
		}
		if (Categories_Text(row, "type", category.type, sizeof(category.type)) && Categories_Text(row, "name", category.name, sizeof(category.name))
			&& Categories_Text(row, "label", category.label, sizeof(category.label)))
		{
			list.PushArray(category);
			Categories_ReadCommands(row, category.type);
			Categories_ReadSlots(row, category.type, extra);
		}
		delete row;
	}
	delete rows;
	if (list.Length == 0)
	{
		delete list; // keep the list we have rather than an empty menu
		delete extra;
		return;
	}
	if (!s_bFromApi || list.Length != s_Categories.Length)
	{
		LogMessage("Backpack: %d item types from the API", list.Length);
	}
	s_bFromApi = true;
	delete s_Categories;
	s_Categories = list;
	Slots_SetExtra(extra);
	delete extra;
}

/** A text field of a row; false when it is missing or empty. */
static bool Categories_Text(JSONObject row, const char[] field, char[] out, int maxlen)
{
	out[0] = '\0';
	if (!row.HasKey(field) || !row.GetString(field, out, maxlen))
	{
		return false;
	}
	TitanAPI_SanitizeRemoteText(out, maxlen);
	return out[0] != '\0';
}

/** A command is letters, digits and "_": nothing else reaches the console. */
static bool Categories_IsCommand(const char[] command)
{
	int len = strlen(command);
	for (int i = 0; i < len; i++)
	{
		if (!IsCharAlpha(command[i]) && !IsCharNumeric(command[i]) && command[i] != '_')
		{
			return false;
		}
	}
	return len > 0;
}

/** Register the commands of a type that neither this nor another plugin has. */
static void Categories_ReadCommands(JSONObject row, const char[] type)
{
	if (!row.HasKey("commands"))
	{
		return;
	}
	JSONArray commands = view_as<JSONArray>(row.Get("commands"));
	if (commands == null)
	{
		return;
	}
	char word[CATEGORY_COMMAND_LEN - 3], alias[CATEGORY_COMMAND_LEN], known[CATEGORY_LEN];
	for (int i = 0; i < commands.Length; i++)
	{
		if (!commands.GetString(i, word, sizeof(word)) || !Categories_IsCommand(word))
		{
			continue;
		}
		FormatEx(alias, sizeof(alias), "sm_%s", word);
		if (s_Commands.GetString(alias, known, sizeof(known)))
		{
			s_Commands.SetString(alias, type); // ours already: only the type can change
		}
		else if (!CommandExists(alias))
		{
			s_Commands.SetString(alias, type);
			RegConsoleCmd(alias, Command_TypeShortcut, "Backpack items of one type");
		}
	}
	delete commands;
}

/** The loadout slots of a type that slots.sp does not have. */
static void Categories_ReadSlots(JSONObject row, const char[] type, ArrayList extra)
{
	if (!row.HasKey("slots"))
	{
		return;
	}
	JSONArray slots = view_as<JSONArray>(row.Get("slots"));
	if (slots == null)
	{
		return;
	}
	ExtraSlot extraSlot;
	for (int i = 0; i < slots.Length; i++)
	{
		JSONObject slot = view_as<JSONObject>(slots.Get(i));
		if (slot == null)
		{
			continue;
		}
		extraSlot.key[0] = '\0';
		if (slot.HasKey("key") && slot.GetString("key", extraSlot.key, sizeof(extraSlot.key))
			&& Categories_IsCommand(extraSlot.key) && !Slots_IsBuiltin(extraSlot.key)
			&& Categories_Text(slot, "label", extraSlot.label, sizeof(extraSlot.label)))
		{
			strcopy(extraSlot.type, sizeof(extraSlot.type), type);
			extraSlot.isText = slot.HasKey("text") && slot.GetBool("text");
			extra.PushArray(extraSlot);
		}
		delete slot;
	}
	delete slots;
}
