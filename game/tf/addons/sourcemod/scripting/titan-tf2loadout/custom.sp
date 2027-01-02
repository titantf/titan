// titan-tf2loadout: custom weapons (titantf/titan#886), TF2 weapons with other stats, one file each from
// titantf/Custom-Weapons (custom_pure.sp reads one). titan_custom_weapons 0, the default: no file is read, the menu says
// nothing and nobody gets one. With 1 a player picks one per class and slot in !tf2loadout (custom_menu.sp). TF2 takes
// it away at each resupply like every weapon of ours, and give.sp gives it again before the TF2 loadout, which then
// leaves that slot alone. A robot weapon, "use my own TF2 weapon" and a mode with its own weapons go before it, as
// they do before the TF2 loadout. The choice is kept in client cookies, one per class: titan.tf has no field for it.

#define CUSTOM_FOLDER "configs/titan/custom-weapons"
#define CUSTOM_CLASSES 10

static ConVar s_cvCustom;
/* CustomWeapon of each good file; null until the first use on a map. */
static ArrayList s_hCustom;
static Cookie s_hChoice[CUSTOM_CLASSES];
static char s_sChoice[MAXPLAYERS + 1][CUSTOM_CLASSES][CUSTOM_CHOICE];

/** Before AutoExecConfig. */
void Custom_CreateConVar()
{
	s_cvCustom = CreateConVar("titan_custom_weapons", "0",
		"Custom weapons (#886): 1 lets players pick one per class and slot in !tf2loadout, 0 off; needs titan_tf2loadout_enabled", _, true, 0.0, true, 1.0);
}

void Custom_Start()
{
	if (GetFeatureStatus(FeatureType_Native, "Cookie.Cookie") != FeatureStatus_Available)
	{
		return; // a choice lasts until the player leaves or the map ends
	}
	for (int cls = 1; cls < CUSTOM_CLASSES; cls++)
	{
		char name[32];
		FormatEx(name, sizeof(name), "titan_custom_weapons_%d", cls);
		s_hChoice[cls] = new Cookie(name, "Custom weapons picked for one class", CookieAccess_Private);
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		Custom_LoadChoice(client);
	}
}

public void OnClientCookiesCached(int client)
{
	Custom_LoadChoice(client);
}

static void Custom_LoadChoice(int client)
{
	if (s_hChoice[1] == null || !IsClientConnected(client) || IsFakeClient(client) || !AreClientCookiesCached(client))
	{
		return;
	}
	for (int cls = 1; cls < CUSTOM_CLASSES; cls++)
	{
		s_hChoice[cls].Get(client, s_sChoice[client][cls], sizeof(s_sChoice[][]));
	}
}

void Custom_Forget(int client)
{
	for (int cls = 0; cls < CUSTOM_CLASSES; cls++)
	{
		s_sChoice[client][cls][0] = '\0';
	}
}

/** Map end: new files count from the next map. */
void Custom_Reset()
{
	delete s_hCustom;
}

/* ------------------------------------- the files ------------------------------------- */

bool Custom_IsOn()
{
	return s_cvCustom.BoolValue && Tf2L_Ready();
}

/** At a map start already, so that reading does not wait for the first spawn. */
void Custom_Load()
{
	if (s_hCustom != null || !Custom_IsOn())
	{
		return;
	}
	s_hCustom = new ArrayList(sizeof(CustomWeapon));
	for (int cls = 1; cls < CUSTOM_CLASSES; cls++)
	{
		Custom_LoadClass(cls);
	}
	Custom_FindItems();
	LogMessage("titan-tf2loadout: %d custom weapons (#886)", s_hCustom.Length);
}

static void Custom_LoadClass(int cls)
{
	char folder[16], path[PLATFORM_MAX_PATH], file[PLATFORM_MAX_PATH];
	Titan_ClassName(view_as<TFClassType>(cls), folder, sizeof(folder));
	BuildPath(Path_SM, path, sizeof(path), "%s/%s", CUSTOM_FOLDER, folder);
	DirectoryListing dir = DirExists(path) ? OpenDirectory(path) : null;
	if (dir == null)
	{
		return;
	}
	ArrayList files = new ArrayList(ByteCountToCells(PLATFORM_MAX_PATH));
	FileType type;
	while (dir.GetNext(file, sizeof(file), type))
	{
		int end = strlen(file) - 4;
		if (type == FileType_File && end > 0 && StrEqual(file[end], ".txt"))
		{
			file[end] = '\0';
			files.PushString(file);
		}
	}
	delete dir;
	files.Sort(Sort_Ascending, Sort_String);
	for (int i = 0; i < files.Length; i++)
	{
		files.GetString(i, file, sizeof(file));
		Custom_LoadFile(cls, folder, file);
	}
	delete files;
}

static void Custom_LoadFile(int cls, const char[] folder, const char[] id)
{
	CustomWeapon weapon;
	char path[PLATFORM_MAX_PATH], names[CUSTOM_ATTRS][64], why[160];
	BuildPath(Path_SM, path, sizeof(path), "%s/%s/%s.txt", CUSTOM_FOLDER, folder, id);
	if (Custom_Read(path, folder, id, weapon, names, why, sizeof(why)))
	{
		weapon.classType = cls;
		weapon.defindex = -1;
		for (int i = 0; i < weapon.count; i++)
		{
			weapon.attrs[i] = TF2Econ_TranslateAttributeNameToDefinitionIndex(names[i]);
			if (weapon.attrs[i] == -1)
			{
				FormatEx(why, sizeof(why), "TF2 has no attribute \"%s\"", names[i]);
			}
		}
	}
	if (why[0] != '\0')
	{
		Custom_Refuse(folder, id, why);
		return;
	}
	s_hCustom.PushArray(weapon, sizeof(weapon));
}

static void Custom_Refuse(const char[] folder, const char[] id, const char[] why)
{
	LogMessage("titan-tf2loadout: the custom weapon %s/%s.txt is refused: %s", folder, id, why);
}

/** The TF2 item each one is made from, in one pass over TF2's items. */
static void Custom_FindItems()
{
	if (s_hCustom.Length == 0)
	{
		return;
	}
	CustomWeapon weapon;
	StringMap found = new StringMap();
	for (int i = 0; i < s_hCustom.Length; i++)
	{
		s_hCustom.GetArray(i, weapon, sizeof(weapon));
		found.SetValue(weapon.inherits, -1);
	}
	char name[64], folder[16];
	int defindex;
	ArrayList items = TF2Econ_GetItemList();
	for (int i = 0; i < items.Length; i++)
	{
		if (TF2Econ_GetItemName(items.Get(i), name, sizeof(name)) && found.GetValue(name, defindex) && defindex == -1)
		{
			found.SetValue(name, items.Get(i));
		}
	}
	delete items;
	for (int i = s_hCustom.Length - 1; i >= 0; i--)
	{
		s_hCustom.GetArray(i, weapon, sizeof(weapon));
		found.GetValue(weapon.inherits, weapon.defindex);
		weapon.slot = Custom_SlotOf(weapon.defindex, weapon.classType);
		if (weapon.slot == -1)
		{
			Titan_ClassName(view_as<TFClassType>(weapon.classType), folder, sizeof(folder));
			Custom_Refuse(folder, weapon.id, "its \"inherits\" is no weapon of this class");
			s_hCustom.Erase(i);
			continue;
		}
		s_hCustom.SetArray(i, weapon, sizeof(weapon));
	}
	delete found;
}

/** 0 to 2, or -1 when this plugin can not make the item for this class. Boots and shields are no weapons here. */
static int Custom_SlotOf(int defindex, int cls)
{
	char classname[64];
	if (defindex == -1 || !Weapons_CanMake(defindex) || !TF2Econ_GetItemClassName(defindex, classname, sizeof(classname))
		|| StrContains(classname, "tf_weapon_") != 0)
	{
		return -1;
	}
	int slot = Tf2L_WeaponSlot(cls, TF2Econ_GetItemLoadoutSlot(defindex, view_as<TFClassType>(cls)));
	return slot < CUSTOM_SLOTS ? slot : -1;
}

/** How many there are now; 0 with the convar off. Their numbers are 1 to that. */
int Custom_Count()
{
	if (!Custom_IsOn())
	{
		return 0;
	}
	Custom_Load();
	return s_hCustom.Length;
}

bool Custom_Get(int number, CustomWeapon weapon)
{
	if (number < 1 || number > Custom_Count())
	{
		return false;
	}
	s_hCustom.GetArray(number - 1, weapon, sizeof(weapon));
	return true;
}

/** The number of the weapon with this id for the class, 0 for none. */
int Custom_Find(int cls, const char[] id)
{
	CustomWeapon weapon;
	int count = id[0] == '\0' ? 0 : Custom_Count();
	for (int number = 1; number <= count; number++)
	{
		if (Custom_Get(number, weapon) && weapon.classType == cls && StrEqual(weapon.id, id))
		{
			return number;
		}
	}
	return 0;
}

/* ------------------------------------ the choice ------------------------------------- */

/** The number of the weapon the player chose for this class and slot, 0 for none that is here. */
int Custom_Chosen(int client, int cls, int slot)
{
	char id[CUSTOM_ID];
	CustomWeapon weapon;
	Custom_ChoiceGet(s_sChoice[client][cls], slot, id, sizeof(id));
	int number = Custom_Find(cls, id);
	return Custom_Get(number, weapon) && weapon.slot == slot ? number : 0;
}

/** `id` "": no custom weapon in that slot any more. Counts from their next resupply. */
void Custom_Choose(int client, int cls, int slot, const char[] id)
{
	Custom_ChoiceSet(s_sChoice[client][cls], sizeof(s_sChoice[][]), slot, id);
	if (s_hChoice[cls] != null && !IsFakeClient(client) && AreClientCookiesCached(client))
	{
		s_hChoice[cls].Set(client, s_sChoice[client][cls]);
	}
}

/* ------------------------------------- giving it ------------------------------------- */

/** The custom weapons the player chose for their class, in the `open` slots (bits) of `plan`. Returns those slots. */
int Custom_Plan(int client, TFClassType cls, PvpOff off, int open, Tf2Item plan[TF2L_SLOTS])
{
	if (off == PvpOff_None && g_cvEnabled.IntValue != 2)
	{
		off = Tf2L_OffNow(); // a mode with the players' own weapons: none that the mode has no stats for (#7056)
	}
	if (s_sChoice[client][view_as<int>(cls)][0] == '\0' || Custom_Count() == 0)
	{
		return 0;
	}
	int slots = 0;
	for (int slot = 0; slot < CUSTOM_SLOTS; slot++)
	{
		if ((open & (1 << slot)) != 0 && Tf2L_GivesIn(Rand_SlotKind(slot), off)
			&& Custom_Item(Custom_Chosen(client, view_as<int>(cls), slot), plan[slot]))
		{
			slots |= 1 << slot;
		}
	}
	return slots;
}

/** The weapon with this number as an item; false for none. */
static bool Custom_Item(int number, Tf2Item item)
{
	CustomWeapon weapon;
	if (!Custom_Get(number, weapon))
	{
		return false;
	}
	Tf2Item made;
	made.classType = weapon.classType;
	made.slot = Rand_SlotKind(weapon.slot);
	made.defindex = weapon.defindex;
	made.quality = -1;
	made.style = -1;
	made.custom = number;
	item = made;
	return true;
}

/** TitanTf2Loadout_GiveCustom: this one now, whatever they chose. The weapon, or -1. */
int Custom_GiveNow(int client, const char[] id)
{
	if (client < 1 || client > MaxClients || !IsClientInGame(client) || !IsPlayerAlive(client))
	{
		return -1;
	}
	CustomWeapon weapon;
	TFClassType cls = TF2_GetPlayerClass(client);
	int number = Custom_Find(view_as<int>(cls), id);
	Tf2Item item;
	if (!Custom_Get(number, weapon) || !Custom_Item(number, item))
	{
		return -1;
	}
	int active;
	int out = Weapons_SlotInHands(client, active);
	if (!Weapons_Put(client, weapon.slot, cls, item))
	{
		return -1;
	}
	Weapons_BackInHands(client, active, out);
	return GetPlayerWeaponSlot(client, weapon.slot);
}

/** The stats of its file, on top of those of the TF2 item (Items_SetLook). */
void Custom_SetStats(int entity, int number)
{
	CustomWeapon weapon;
	if (!Custom_Get(number, weapon))
	{
		return;
	}
	for (int i = 0; i < weapon.count; i++)
	{
		float value = weapon.values[i];
		if (TF2Attrib_IsIntegerValue(weapon.attrs[i]))
		{
			value = view_as<float>(RoundToNearest(value));
		}
		TF2Attrib_SetByDefIndex(entity, weapon.attrs[i], value);
	}
}

/** Its clip was filled before it had its stats: again. `full`: the ammo too, so nobody has more than it can hold. */
void Custom_Refill(int client, int weapon, bool full)
{
	ActivateEntity(weapon);
	int type = GetEntProp(weapon, Prop_Send, "m_iPrimaryAmmoType");
	if (full && type >= 0 && !Tf2L_IsOn("tf2x1000_enabled"))
	{
		SetEntProp(client, Prop_Send, "m_iAmmo", 0, _, type); // Weapons_Fill gives the most it can hold
	}
}

public any Native_GiveCustom(Handle plugin, int params)
{
	char id[CUSTOM_ID];
	GetNativeString(2, id, sizeof(id));
	return Custom_GiveNow(GetNativeCell(1), id);
}
