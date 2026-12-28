// pets_tf2: a pet that is an item (titantf/titan#1608). The pet in the player's Pet slot (loadout.slots.pet, from
// titan-api) wins over a staff pet saved in !pets (staff.sp). The values are read when the
// account loads and when its loadout changes, and kept here: getters are too slow for every tick.
// A field that is missing does no harm: the pet looks and behaves as its species does.
// One log line at every equip and hunger change: "[pets] pet item: ..., Crow (Rare) level 3, fed, perks +4.5% XP",
// with its gender, age and size (#2017, age.sp), and its title and Unusual effect when it has them (#1949, title.sp).

#define ITEM_SLOT "loadout.slots.pet"
#define ITEM_PET  "loadout.slots.pet.pet."
#define COPY_LEN   40
#define RARITY_LEN 16
#define PERKS_LEN  128
#define TITLE_LEN  64
#define AGE_LEN    48 // "female baby, hatched today" (age.sp)

enum { HUNGER_FED, HUNGER_HUNGRY, HUNGER_STARVING };
char g_HungerWord[][] = { "fed", "hungry", "starving" };
char g_MoodWord[][] = { "calm", "playful", "shy", "brave", "lazy", "curious" }; // in the order of MOOD_*

enum struct PetItem
{
	bool filled;    // the Pet slot has a pet in it
	char copy[COPY_LEN];  // its inventory id
	int species;    // its number in pets.cfg
	int look;       // the number of the player skin it is shown as (#366, looks.sp), 0 = its own look
	char name[NAME_LEN];
	bool dyed;      // it has a colour of its own
	int colour[3];
	int skin;       // -1 = as its species has it
	float size;     // times the size of its species, 0 = none
	char effect[NAME_LEN];
	int mood;       // MOOD_*
	int level;
	int attack;     // what it fights other pets with (#3611), 0 = the website did not say
	int defence;
	int health;
	int hunger;     // HUNGER_*
	char rarity[RARITY_LEN];
	char perks[PERKS_LEN]; // for the log line and the menu
	float cash;     // percent of the cash perk (cash.sp)
	char title[TITLE_LEN];  // the words over it, "" = none (#1949)
	int titleColour[3];
	int unusual;    // UNUSUAL_*: the kind of its Unusual effect, which is there instead of `effect`
	char system[UNUSUAL_SYSTEM_LEN];
	bool onTitle;   // that effect is the one of its title, so it plays around the letters
	int gender;     // GENDER_*
	int born;       // Unix seconds, 0 = the website did not say
	int grownAt;    // when it is no baby any more, 0 = it is grown up
	bool baby;      // `size` is that of a baby
	bool birthday;  // today
}

PetItem g_Item[MAXPLAYERS + 1];
PetItem g_CopyItem[MAXPLAYERS + 1]; // of the pet a disguise copies (disguise.sp)
float g_HopFrom[MAXPLAYERS + 1];    // when a pet without an eating animation began to hop, 0 = it does not
static bool s_Read[MAXPLAYERS + 1];

/** A new connection: nothing is known about the player yet. */
void Item_Reset(int client)
{
	PetItem none;
	g_Item[client] = none;
	g_CopyItem[client] = none;
	g_HopFrom[client] = 0.0;
	s_Read[client] = false;
	Hats_Reset(client);
}

bool Item_Filled(int client)
{
	return g_Item[client].filled;
}

/** The number of the pet in the slot, 0 when this server does not have its model. */
int Item_Species(int client)
{
	return PetExists(g_Item[client].species) ? g_Item[client].species : 0;
}

/** The number of the pet it is shown as: its look (#366), or its species without one this server has. */
int Item_Shown(int client)
{
	return PetExists(g_Item[client].look) ? g_Item[client].look : Item_Species(client);
}

/** The number a player's own pet is called by when `type` is shown: an item keeps its species under any look. */
int Item_Kind(int client, int type)
{
	int species = g_Item[client].species;
	return Item_Filled(client) && Loan_Type(client) == 0 && species <= g_PetCount ? species : type;
}

/** Reads the slot when that did not happen yet (the plugin was loaded late). Shows nothing: a spawn or Timer_Missing does. */
void Item_Check(int client)
{
	if (!s_Read[client])
		Item_Read(client, false);
}

/** titan-api runs: the slots of everyone who is here already. */
void Item_ReadAll()
{
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientConnected(i))
			Item_Check(i);
	}
}

/** Reads the Pet slot and the hats (hats.sp). A pet that looks different now is put out again, unless `show` is false. */
void Item_Read(int client, bool show = true)
{
	if (!g_Api || !IsClientConnected(client) || IsFakeClient(client) || !TitanAPI_IsPlayerLoaded(client))
		return;
	s_Read[client] = true;
	bool hats = Hats_Read(client);
	PetItem now, old;
	ReadSlot(client, now);
	old = g_Item[client];
	g_Item[client] = now;
	bool sameExtras = SameExtras(now, old);
	if (now.filled && (!old.filled || now.hunger != old.hunger || !StrEqual(now.copy, old.copy) || !sameExtras))
		LogItem(client);
	if (!show || Copy_Type(client) != 0 || !IsClientInGame(client)) // a copied pet is not theirs
		return;
	if (Item_Same(now, old))
	{
		if (hats)
			Hats_Keep(client);
		if (!sameExtras) // the pet stays where it is, with another title or effect
			Title_Redo(client);
		return;
	}
	KillPet(client, false);
	if (IsPlayerAlive(client) && GetClientTeam(client) >= 2 && PetType(client) > 0)
		SpawnPet(client);
}

static void ReadSlot(int client, PetItem item)
{
	int value;
	if (!TitanAPI_GetInt(client, ITEM_PET ... "species", value) || value <= 0)
		return;
	item.filled = true;
	item.species = value;
	TitanAPI_GetString(client, ITEM_PET ... "copy", item.copy, COPY_LEN);
	if (TitanAPI_GetString(client, ITEM_PET ... "name", item.name, NAME_LEN))
		ItemText(item.name, NAME_LEN);
	if (TitanAPI_GetString(client, ITEM_SLOT ... ".quality", item.rarity, RARITY_LEN))
		ItemText(item.rarity, RARITY_LEN);

	char text[NAME_LEN];
	if (TitanAPI_GetString(client, ITEM_PET ... "colour", text, sizeof text))
		item.dyed = ReadColour(text, item.colour);
	item.skin = TitanAPI_GetInt(client, ITEM_PET ... "skin", value) && value >= 0 && value <= 255 ? value : -1;

	if (TitanAPI_GetInt(client, ITEM_PET ... "look", value) && value > 0)
		item.look = value;

	int shown = PetExists(item.look) ? item.look : item.species; // the size stays inside the limits of what is seen
	bool known = shown <= g_PetCount;
	if (!TitanAPI_GetInt(client, ITEM_PET ... "size", value))
		value = 100;
	item.size = Item_Size(value, known ? g_Pet[shown].sizeMin : SIZE_MIN, known ? g_Pet[shown].sizeMax : SIZE_MAX);
	Age_Read(client, item);
	if (item.baby)
		item.size = Item_Baby(item.size, known ? g_Pet[shown].sizeMin : SIZE_MIN);

	if (TitanAPI_GetString(client, ITEM_PET ... "effect", text, sizeof text) && IsEffectName(text))
		strcopy(item.effect, NAME_LEN, text);
	if (TitanAPI_GetString(client, ITEM_PET ... "mood", text, sizeof text))
		item.mood = WordIndex(text, g_MoodWord, sizeof g_MoodWord);
	if (TitanAPI_GetString(client, ITEM_PET ... "hunger", text, sizeof text))
		item.hunger = WordIndex(text, g_HungerWord, sizeof g_HungerWord);
	item.level = TitanAPI_GetInt(client, ITEM_PET ... "level", value) && value > 0 ? value : 1;
	item.attack = TitanAPI_GetInt(client, ITEM_PET ... "stats.attack", value) && value > 0 ? value : 0;
	item.defence = TitanAPI_GetInt(client, ITEM_PET ... "stats.defence", value) && value > 0 ? value : 0;
	item.health = TitanAPI_GetInt(client, ITEM_PET ... "stats.health", value) && value > 0 ? value : 0;
	ReadPerks(client, item);
	ReadExtras(client, item);
}

/** Its title, and the one Unusual effect of the pet: its own, or else its title's (#1949). */
static void ReadExtras(int client, PetItem item)
{
	if (TitanAPI_GetString(client, ITEM_PET ... "title", item.title, TITLE_LEN))
		ItemText(item.title, TITLE_LEN);
	char text[UNUSUAL_SYSTEM_LEN + 8];
	if (!TitanAPI_GetString(client, ITEM_PET ... "titleColour", text, sizeof text) || !ReadColour(text, item.titleColour))
	{
		for (int i = 0; i < 3; i++)
			item.titleColour[i] = 255;
	}
	for (int step = 0; step < 8 && Title_Light(item.titleColour[0], item.titleColour[1], item.titleColour[2]) < TITLE_LIGHT; step++)
	{
		for (int i = 0; i < 3; i++)
			item.titleColour[i] = Title_Lighter(item.titleColour[i]);
	}
	if (TitanAPI_GetString(client, ITEM_SLOT ... ".unusual", text, sizeof text))
		item.unusual = Unusual_Parse(text, item.system, UNUSUAL_SYSTEM_LEN);
	if (item.unusual != UNUSUAL_NONE || !TitanAPI_GetString(client, ITEM_PET ... "titleEffect", text, sizeof text))
		return;
	item.unusual = Unusual_Parse(text, item.system, UNUSUAL_SYSTEM_LEN);
	item.onTitle = item.unusual != UNUSUAL_NONE;
}

/** The place of `text` in `words`, 0 for a word this version does not know. */
static int WordIndex(const char[] text, const char[][] words, int count)
{
	for (int i = 0; i < count; i++)
	{
		if (StrEqual(text, words[i]))
			return i;
	}
	return 0;
}

/** Text from the website: no colour codes, no half characters. */
void ItemText(char[] text, int maxlength)
{
	TitanAPI_SanitizeRemoteText(text, maxlength);
	Titan_Utf8Clean(text);
	TrimString(text);
}

/** "RRGGBB" to its three numbers; false for anything else. */
bool ReadColour(const char[] text, int rgb[3])
{
	int value;
	if (strlen(text) != 6 || StringToIntEx(text, value, 16) != 6 || value < 0)
		return false;
	rgb[0] = (value >> 16) & 0xFF;
	rgb[1] = (value >> 8) & 0xFF;
	rgb[2] = value & 0xFF;
	return true;
}

bool IsEffectName(const char[] text)
{
	for (int i = 0; text[i] != '\0'; i++)
	{
		if (!IsCharAlpha(text[i]) && !IsCharNumeric(text[i]) && text[i] != '_')
			return false;
	}
	return text[0] != '\0';
}

/** The perks as text, in the words of the website ("+4.5% XP, +1% MvM cash"), and the cash perk, which this plugin does itself (cash.sp). */
static void ReadPerks(int client, PetItem item)
{
	int tenths;
	if (TitanAPI_GetInt(client, ITEM_PET ... "perks.cash", tenths) && tenths > 0)
		item.cash = float(tenths) / 10.0;
	static const char names[][] = { "xp", "cash", "wear", "contracts", "credits", "luck", "present" };
	static const char words[][] = { "XP", "MvM cash", "custom weapon wear", "contract XP", "credits", "drop luck", "daily present" };
	char path[64], tenth[4];
	for (int i = 0; i < sizeof names; i++)
	{
		FormatEx(path, sizeof path, ITEM_PET ... "perks.%s", names[i]);
		if (!TitanAPI_GetInt(client, path, tenths) || tenths <= 0)
			continue;
		tenth[0] = '\0';
		if (tenths % 10 != 0)
			FormatEx(tenth, sizeof tenth, ".%d", tenths % 10);
		// Wear is the one perk that takes away.
		Format(item.perks, PERKS_LEN, "%s%s%s%d%s%% %s", item.perks, item.perks[0] == '\0' ? "" : ", ",
			StrEqual(names[i], "wear") ? "-" : "+", tenths / 10, tenth, words[i]);
	}
}

static void LogItem(int client)
{
	int type = g_Item[client].species;
	char perks[PERKS_LEN + 8];
	if (g_Item[client].perks[0] == '\0')
		strcopy(perks, sizeof perks, "no perks");
	else
		FormatEx(perks, sizeof perks, "perks %s", g_Item[client].perks);
	char extras[TITLE_LEN + UNUSUAL_SYSTEM_LEN + AGE_LEN + 64];
	if (g_Item[client].born > 0)
	{
		Age_Line(g_Item[client], extras, sizeof extras);
		Format(extras, sizeof extras, ", %s, size %.2f%s", extras, g_Item[client].size, g_Item[client].birthday ? ", birthday" : "");
	}
	if (g_Item[client].title[0] != '\0')
		Format(extras, sizeof extras, "%s, title \"%s\"", extras, g_Item[client].title);
	if (g_Item[client].unusual != UNUSUAL_NONE)
		Format(extras, sizeof extras, "%s, Unusual%s %s", extras, g_Item[client].onTitle ? " title" : "", g_Item[client].system);
	LogMessage("[pets] pet item: %N, %s (%s) level %d, %s, %s%s%s", client, type <= g_PetCount ? g_Pet[type].name : "unknown",
		g_Item[client].rarity, g_Item[client].level, g_HungerWord[g_Item[client].hunger], perks, extras,
		PetExists(type) ? "" : " (not on this server)");
}

/** Whether both look the same, so the pet that is out can stay. Its effect and title are SameExtras. */
bool Item_Same(PetItem a, PetItem b)
{
	return a.filled == b.filled && a.species == b.species && a.look == b.look && a.dyed == b.dyed
		&& a.colour[0] == b.colour[0] && a.colour[1] == b.colour[1] && a.colour[2] == b.colour[2] && a.skin == b.skin && a.size == b.size
		&& StrEqual(a.copy, b.copy);
}

static bool SameExtras(PetItem a, PetItem b)
{
	return StrEqual(a.effect, b.effect) && StrEqual(a.title, b.title) && a.titleColour[0] == b.titleColour[0]
		&& a.titleColour[1] == b.titleColour[1] && a.titleColour[2] == b.titleColour[2] && a.unusual == b.unusual
		&& StrEqual(a.system, b.system) && a.onTitle == b.onTitle;
}

// What the pet beside the player is like: their own, or on a disguise the one it copies.

bool Pet_IsItem(int client)
{
	if (Copy_Type(client) == 0 && Loan_Type(client) > 0)
		return false; // a pet on loan has the plain look of its species
	return Copy_Type(client) != 0 ? g_CopyItem[client].filled : g_Item[client].filled;
}

/** Times the size of its species. */
float Pet_Size(int client)
{
	if (Copy_Type(client) == 0 && Loan_Type(client) > 0)
		return 1.0;
	float size = Copy_Type(client) != 0 ? g_CopyItem[client].size : g_Item[client].size;
	return size > 0.0 ? size : 1.0;
}

/** The model scale to set, 0 = the model stays as it is. */
float Pet_Scale(int client, int type)
{
	float size = Pet_Size(client);
	if (g_Pet[type].modelScale > 0.0)
		return g_Pet[type].modelScale * size;
	return size == 1.0 ? 0.0 : size;
}

float Pet_Lift(int client, int type)
{
	return g_Pet[type].lift * Pet_Size(client);
}

int Pet_Mood(int client)
{
	if (Copy_Type(client) == 0 && Loan_Type(client) > 0)
		return 0;
	return Copy_Type(client) != 0 ? g_CopyItem[client].mood : g_Item[client].mood;
}

/** The skin of an item, or the breed that staff chose in !pets. A look has its own: the genes count the skins of the species. */
int Pet_Skin(int client, int type)
{
	bool copied = Copy_Type(client) != 0;
	int skin = copied ? g_CopyItem[client].skin : g_Item[client].skin;
	int species = copied ? g_CopyItem[client].species : g_Item[client].species;
	if (Pet_IsItem(client))
		return skin >= 0 && type == species ? skin : g_Pet[type].skin;
	skin = Copy_Skin(client);
	return skin > 0 ? skin : g_Pet[type].skin;
}

/** The colour of an item; false when it has none or its species cannot be coloured. */
bool Pet_Colour(int client, int type, int rgb[3])
{
	if (!g_Pet[type].canBeColored || !Pet_IsItem(client))
		return false;
	if (Copy_Type(client) != 0)
	{
		rgb = g_CopyItem[client].colour;
		return g_CopyItem[client].dyed;
	}
	rgb = g_Item[client].colour;
	return g_Item[client].dyed;
}

/** What the player's own pet is called. */
void Pet_Name(int client, char[] name, int maxlength)
{
	int type = g_Item[client].species;
	if (!g_Item[client].filled)
		strcopy(name, maxlength, g_Name[client]);
	else if (g_Item[client].name[0] != '\0')
		strcopy(name, maxlength, g_Item[client].name);
	else
		strcopy(name, maxlength, type <= g_PetCount ? g_Pet[type].name : UNNAMED);
}

/** It got food: its eating animation, or a few little hops. */
void Pet_Eat(int client)
{
	int type = PetType(client), pet = PetEntity(client);
	if (type == 0 || pet == -1 || Copy_Type(client) != 0 || PetUnseen(client))
		return;
	if (g_Walk[client])
		Npc_Eat(client, pet, type);
	else if (!Anim_Eat(client))
		g_HopFrom[client] = GetGameTime();
}

/** "Rex the Crow", and "Crow" for a pet without a name. One with an Unusual effect is an "Unusual Crow", as on the website. */
void Pet_Title(int client, int type, char[] text, int maxlength)
{
	char name[NAME_LEN];
	Pet_Name(client, name, sizeof name);
	bool unusual = Item_Filled(client) && g_Item[client].unusual != UNUSUAL_NONE && !g_Item[client].onTitle;
	bool named = !Item_Filled(client) || g_Item[client].name[0] != '\0';
	FormatEx(text, maxlength, "%s%s%s%s", named ? name : "", named ? " the " : "", unusual ? "Unusual " : "", g_Pet[Item_Kind(client, type)].name);
}
