// titan-tf2loadout: the reader of one custom weapon file (titantf/titan#886) and the text a player's choice is kept as.
// The files are those of titantf/Custom-Weapons, one weapon each, in the KeyValues format of Custom Weapons X. A file
// that is not right is refused with a reason in plain words, never with an error. Tested by
// tests/test-titan-custom-weapons.sp. What only TF2 knows (its items and attributes) is looked up in custom.sp.

/** The most attributes of one weapon, and the fewest. */
#define CUSTOM_ATTRS 8
#define CUSTOM_ATTRS_MIN 2
/** Room for the name of a file without .txt. */
#define CUSTOM_ID 32
/** The slots a custom weapon can be for: primary, secondary, melee. */
#define CUSTOM_SLOTS 3
/** Room for the choice of one class. A cookie holds 100. */
#define CUSTOM_CHOICE 96
/** No attribute is more than this, up or down. */
#define CUSTOM_VALUE_MAX 100.0

enum struct CustomWeapon
{
	int classType;
	/** Where the player has it (GetPlayerWeaponSlot). */
	int slot;
	/** The TF2 item it is made from. */
	int defindex;
	char id[CUSTOM_ID];
	char name[40];
	char inherits[64];
	/** One line for the player, "" for none. */
	char about[128];
	int count;
	int attrs[CUSTOM_ATTRS];
	float values[CUSTOM_ATTRS];
}

/**
 * Reads one file. `folder` is the class it is for ("scout"), `id` its name without .txt; `names` gets the names of its
 * attributes. False: it is refused, and `why` says for what.
 */
bool Custom_Read(const char[] path, const char[] folder, const char[] id, CustomWeapon weapon, char names[CUSTOM_ATTRS][64],
	char[] why, int maxlen)
{
	why[0] = '\0';
	weapon.count = 0;
	weapon.name[0] = '\0';
	weapon.inherits[0] = '\0';
	weapon.about[0] = '\0';
	strcopy(weapon.id, sizeof(weapon.id), id);
	if (!Custom_IsId(id))
	{
		strcopy(why, maxlen, "its name may only have a-z, 0-9 and -, 30 at most");
		return false;
	}
	if (!Custom_IsWhole(path))
	{
		strcopy(why, maxlen, "it is not there, empty or cut off");
		return false;
	}
	KeyValues kv = new KeyValues("Items");
	if (kv.ImportFromFile(path))
	{
		Custom_ReadItems(kv, folder, weapon, names, why, maxlen);
	}
	else
	{
		strcopy(why, maxlen, "it can not be read");
	}
	delete kv;
	return why[0] == '\0';
}

/** a-z, 0-9 and -, starting with a letter or digit. */
bool Custom_IsId(const char[] id)
{
	int length = strlen(id);
	if (length == 0 || length > 30 || id[0] == '-')
	{
		return false;
	}
	for (int i = 0; i < length; i++)
	{
		if (id[i] != '-' && !IsCharNumeric(id[i]) && (id[i] < 'a' || id[i] > 'z'))
		{
			return false;
		}
	}
	return true;
}

/** Every { of the file has its }. TF2's reader takes what is there of a file that was cut off. */
static bool Custom_IsWhole(const char[] path)
{
	File file = FileExists(path) ? OpenFile(path, "r") : null;
	if (file == null)
	{
		return false;
	}
	char line[512];
	int open = 0;
	bool list = false;
	bool quoted = false;
	while (open >= 0 && file.ReadLine(line, sizeof(line)))
	{
		for (int i = 0; line[i] != '\0' && (quoted || line[i] != '/' || line[i + 1] != '/'); i++)
		{
			if (line[i] == '"')
			{
				quoted = !quoted;
			}
			else if (!quoted && line[i] == '{')
			{
				list = true;
				open++;
			}
			else if (!quoted && line[i] == '}')
			{
				open--;
			}
		}
	}
	delete file;
	return list && open == 0 && !quoted;
}

/** The list "Items" with its one weapon. */
static void Custom_ReadItems(KeyValues kv, const char[] folder, CustomWeapon weapon, char names[CUSTOM_ATTRS][64], char[] why, int maxlen)
{
	char text[96], uid[96];
	kv.GetSectionName(text, sizeof(text));
	if (!StrEqual(text, "Items", false) || !kv.GotoFirstSubKey(false))
	{
		strcopy(why, maxlen, "it has no list \"Items\" with a weapon in it");
		return;
	}
	FormatEx(uid, sizeof(uid), "tf.titan.%s.%s", folder, weapon.id);
	kv.GetSectionName(text, sizeof(text));
	if (!StrEqual(text, uid, false))
	{
		FormatEx(why, maxlen, "the weapon in it must be %s", uid);
		return;
	}
	if (kv.GotoNextKey(false))
	{
		strcopy(why, maxlen, "it has more than one weapon");
		return;
	}
	if (kv.GotoFirstSubKey(false))
	{
		do
		{
			if (!Custom_ReadKey(kv, weapon, names, why, maxlen))
			{
				return;
			}
		}
		while (kv.GotoNextKey(false));
	}
	int length = strlen(weapon.name);
	if (length < 3 || length > 32)
	{
		strcopy(why, maxlen, "its \"name\" must be 3 to 32 characters");
	}
	else if (weapon.inherits[0] == '\0')
	{
		strcopy(why, maxlen, "it has no \"inherits\", the TF2 item it is made from");
	}
	else if (weapon.count < CUSTOM_ATTRS_MIN)
	{
		FormatEx(why, maxlen, "it needs %d attributes at least", CUSTOM_ATTRS_MIN);
	}
}

/** One key of the weapon. KeyValues can give the name of a key back in other case. */
static bool Custom_ReadKey(KeyValues kv, CustomWeapon weapon, char names[CUSTOM_ATTRS][64], char[] why, int maxlen)
{
	char key[64];
	kv.GetSectionName(key, sizeof(key));
	if (StrEqual(key, "name", false))
	{
		kv.GetString(NULL_STRING, weapon.name, sizeof(weapon.name));
	}
	else if (StrEqual(key, "inherits", false))
	{
		kv.GetString(NULL_STRING, weapon.inherits, sizeof(weapon.inherits));
	}
	else if (StrEqual(key, "attributes_game", false))
	{
		return Custom_ReadAttributes(kv, weapon, names, why, maxlen);
	}
	else if (StrEqual(key, "extdata", false))
	{
		if (kv.JumpToKey("titan"))
		{
			kv.GetString("description", weapon.about, sizeof(weapon.about));
			kv.GoBack();
		}
	}
	else if (StrEqual(key, "keep_static_attrs", false))
	{
		// The TF2 item always keeps its own attributes here.
		if (kv.GetNum(NULL_STRING) != 1)
		{
			strcopy(why, maxlen, "\"keep_static_attrs\" can only be 1");
			return false;
		}
	}
	else if (!StrEqual(key, "localized_name", false))
	{
		FormatEx(why, maxlen, "it has \"%s\", which this server does not know", key);
		return false;
	}
	return true;
}

static bool Custom_ReadAttributes(KeyValues kv, CustomWeapon weapon, char names[CUSTOM_ATTRS][64], char[] why, int maxlen)
{
	if (!kv.GotoFirstSubKey(false))
	{
		return true; // too few, said at the end
	}
	char text[32];
	do
	{
		if (weapon.count >= CUSTOM_ATTRS)
		{
			FormatEx(why, maxlen, "it has more than %d attributes", CUSTOM_ATTRS);
			return false;
		}
		kv.GetSectionName(names[weapon.count], sizeof(names[]));
		kv.GetString(NULL_STRING, text, sizeof(text));
		float value = StringToFloat(text);
		if (!Custom_IsNumber(text) || value > CUSTOM_VALUE_MAX || value < -CUSTOM_VALUE_MAX)
		{
			FormatEx(why, maxlen, "\"%s\" must be a number, %d at most", names[weapon.count], RoundToNearest(CUSTOM_VALUE_MAX));
			return false;
		}
		weapon.values[weapon.count] = value;
		weapon.count++;
	}
	while (kv.GotoNextKey(false));
	kv.GoBack();
	return true;
}

/** Like 3, -0.5 or 1.25. */
bool Custom_IsNumber(const char[] text)
{
	int i = text[0] == '-' ? 1 : 0;
	int digits = 0;
	int dots = 0;
	for (; text[i] != '\0'; i++)
	{
		if (IsCharNumeric(text[i]))
		{
			digits++;
		}
		else if (text[i] == '.' && digits > 0 && dots == 0 && IsCharNumeric(text[i + 1]))
		{
			dots++;
		}
		else
		{
			return false;
		}
	}
	return digits > 0;
}

/* ------------------------------------ the choice ------------------------------------- */

/** The weapon chosen for this slot out of "pit-stop;;" (primary; secondary; melee), "" for none. */
void Custom_ChoiceGet(const char[] choice, int slot, char[] id, int maxlen)
{
	char parts[CUSTOM_SLOTS][CUSTOM_ID];
	ExplodeString(choice, ";", parts, sizeof(parts), sizeof(parts[]));
	id[0] = '\0';
	if (slot >= 0 && slot < CUSTOM_SLOTS && Custom_IsId(parts[slot]))
	{
		strcopy(id, maxlen, parts[slot]);
	}
}

/** The same text with another weapon for this slot; "" when no slot has one any more. */
void Custom_ChoiceSet(char[] choice, int maxlen, int slot, const char[] id)
{
	char parts[CUSTOM_SLOTS][CUSTOM_ID];
	bool some = false;
	for (int i = 0; i < CUSTOM_SLOTS; i++)
	{
		if (i == slot)
		{
			strcopy(parts[i], sizeof(parts[]), id);
		}
		else
		{
			Custom_ChoiceGet(choice, i, parts[i], sizeof(parts[]));
		}
		some = some || parts[i][0] != '\0';
	}
	choice[0] = '\0';
	if (some)
	{
		FormatEx(choice, maxlen, "%s;%s;%s", parts[0], parts[1], parts[2]);
	}
}
