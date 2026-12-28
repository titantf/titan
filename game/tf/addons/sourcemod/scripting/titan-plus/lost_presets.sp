// titan-plus: lost trail presets (titantf/titan#374), in !lt under Presets: the whole setup saved under a
// name, to wear, replace or delete later. Free for everyone.
//
// The presets are in the player's account (`plus.lostPresets` of the snapshot, oldest first). Every action is
// `plus.set {field:"lostPreset", action, name}`: the server saves the trails it has stored, so only the name is
// sent. As with the other settings the local copy changes at once and is read again when the server refuses
// (titan-plus.sp).
//
// A preset is no way around Titan+ (#1817): loading asks Lost_MayWear for every point, the server asks the same
// rule, and Lost_Spawn asks again. The points it leaves out keep what the player has.

char g_sLostPreset[MAXPLAYERS + 1][LOST_PRESET_NAME_LEN]; // the preset whose menu is open

int Lost_PresetCount(int client)
{
	int count = TitanAPI_GetArrayLength(client, "plus.lostPresets");
	if (count < 0)
	{
		return 0;
	}
	return count > LOST_PRESETS_MAX ? LOST_PRESETS_MAX : count;
}

void Lost_PresetName(int client, int index, char[] name, int maxlen)
{
	char path[64];
	Format(path, sizeof(path), "plus.lostPresets.%d.name", index);
	if (!TitanAPI_GetString(client, path, name, maxlen))
	{
		name[0] = '\0';
	}
}

/** Place of the preset with this name (A-Z in any case, as on the server), or -1. */
int Lost_FindPreset(int client, const char[] name)
{
	char other[LOST_PRESET_NAME_LEN];
	int count = Lost_PresetCount(client);
	for (int i = 0; i < count; i++)
	{
		Lost_PresetName(client, i, other, sizeof(other));
		if (StrEqual(name, other, false))
		{
			return i;
		}
	}
	return -1;
}

void Lost_ReadPreset(int client, int index, char trails[LOST_POINTS][LOST_VALUE_MAX])
{
	char path[64];
	for (int i = 0; i < LOST_POINTS; i++)
	{
		Format(path, sizeof(path), "plus.lostPresets.%d.trails.%s", index, g_sLostKeys[i]);
		if (!TitanAPI_GetString(client, path, trails[i], LOST_VALUE_MAX))
		{
			trails[i][0] = '\0';
		}
	}
}

/**
 * The first point with an effect the player may not wear, or -1. `open`: the preset can be loaded, because
 * nothing is locked or it has another effect too.
 */
int Lost_PresetLocked(int client, const char trails[LOST_POINTS][LOST_VALUE_MAX], bool &open)
{
	int locked = -1;
	bool other = false;
	for (int i = 0; i < LOST_POINTS; i++)
	{
		if (!Lost_MayWear(client, i, trails[i]))
		{
			locked = locked == -1 ? i : locked;
		}
		else if (trails[i][0] != '\0')
		{
			other = true;
		}
	}
	open = locked == -1 || other;
	return locked;
}

bool Lost_EmitPreset(int client, const char[] action, const char[] name)
{
	JSONObject payload = new JSONObject();
	payload.SetString("field", "lostPreset");
	payload.SetString("action", action);
	payload.SetString("name", name);
	bool ok = TitanAPI_Emit(client, TITAN_EV_PLUS_SET, payload, TITAN_EV_PLUS_SET_FLAGS);
	delete payload;
	if (!ok)
	{
		Plus_Reply(client, "Your presets could not be changed right now. Try again in a moment.");
	}
	return ok;
}

/* ---------------------------------- local copy ----------------------------- */

void Lost_PatchPreset(int client, int index, const char[] name, const char trails[LOST_POINTS][LOST_VALUE_MAX])
{
	char path[64];
	JSONObject patch = new JSONObject();
	patch.SetString("name", name);
	Format(path, sizeof(path), "plus.lostPresets.%d", index);
	TitanAPI_PatchLocal(client, path, patch);
	delete patch;
	patch = new JSONObject();
	for (int i = 0; i < LOST_POINTS; i++)
	{
		patch.SetString(g_sLostKeys[i], trails[i]);
	}
	Format(path, sizeof(path), "plus.lostPresets.%d.trails", index);
	TitanAPI_PatchLocal(client, path, patch);
	delete patch;
}

void Lost_PatchPresetCount(int client, int count)
{
	JSONObject patch = new JSONObject();
	patch.SetInt("length", count);
	TitanAPI_PatchLocal(client, "plus.lostPresets", patch);
	delete patch;
}

/* ----------------------------------- actions ------------------------------- */

/** True, with the answer in chat, when there is nothing to save or no room for a new preset. */
bool Lost_RefuseSave(int client, bool replaces)
{
	if (!Lost_HasAny(client))
	{
		Plus_Reply(client, "You have no lost trail to save. Pick an effect first.");
		return true;
	}
	if (!replaces && Lost_PresetCount(client) >= LOST_PRESETS_MAX)
	{
		Plus_Reply(client, "You have %d presets, which is the most you can have. Replace or delete one first.", LOST_PRESETS_MAX);
		return true;
	}
	return false;
}

void Lost_SavePreset(int client, const char[] name)
{
	int index = Lost_FindPreset(client, name);
	bool replaces = index != -1;
	if (Lost_RefuseSave(client, replaces) || !Lost_EmitPreset(client, "save", name))
	{
		return;
	}
	char trails[LOST_POINTS][LOST_VALUE_MAX];
	for (int i = 0; i < LOST_POINTS; i++)
	{
		strcopy(trails[i], LOST_VALUE_MAX, g_sLost[client][i]);
	}
	if (!replaces)
	{
		index = Lost_PresetCount(client);
		Lost_PatchPresetCount(client, index + 1);
	}
	Lost_PatchPreset(client, index, name, trails);
	if (replaces)
	{
		Plus_Reply(client, "The preset \"%s\" now has your current lost trails.", name);
	}
	else
	{
		Plus_Reply(client, "Your lost trails were saved as \"%s\".", name);
	}
}

void Lost_LoadPreset(int client, int index)
{
	char name[LOST_PRESET_NAME_LEN], trails[LOST_POINTS][LOST_VALUE_MAX];
	Lost_PresetName(client, index, name, sizeof(name));
	Lost_ReadPreset(client, index, trails);
	bool open;
	int locked = Lost_PresetLocked(client, trails, open);
	if (locked != -1)
	{
		char effect[96];
		Lost_EffectName(locked, trails[locked], effect, sizeof(effect));
		Lost_Refuse(client, locked, trails[locked], effect);
	}
	if (!open || !Lost_EmitPreset(client, "load", name))
	{
		return;
	}
	JSONObject patch = new JSONObject();
	for (int i = 0; i < LOST_POINTS; i++)
	{
		if (!Lost_MayWear(client, i, trails[i]))
		{
			continue;
		}
		strcopy(g_sLost[client][i], LOST_VALUE_MAX, trails[i]);
		patch.SetString(g_sLostKeys[i], trails[i]);
	}
	TitanAPI_PatchLocal(client, "plus.lostTrails", patch);
	delete patch;
	Lost_Spawn(client);
	PrintHintText(client, "Loaded the preset \"%s\".", name);
	if (locked != -1)
	{
		Plus_Reply(client, "The Titan+ effects of \"%s\" were left out. The rest is on.", name);
	}
}

void Lost_DeletePreset(int client, int index)
{
	char name[LOST_PRESET_NAME_LEN], next[LOST_PRESET_NAME_LEN], trails[LOST_POINTS][LOST_VALUE_MAX];
	Lost_PresetName(client, index, name, sizeof(name));
	if (!Lost_EmitPreset(client, "delete", name))
	{
		return;
	}
	int count = Lost_PresetCount(client);
	for (int i = index; i < count - 1; i++)
	{
		Lost_PresetName(client, i + 1, next, sizeof(next));
		Lost_ReadPreset(client, i + 1, trails);
		Lost_PatchPreset(client, i, next, trails);
	}
	Lost_PatchPresetCount(client, count - 1);
	Plus_Reply(client, "The preset \"%s\" was deleted.", name);
}

/** The next chat line is the name of a new preset. */
void Lost_AskPresetName(int client)
{
	if (Lost_RefuseSave(client, false))
	{
		return;
	}
	if (!g_bChat || !TitanChat_CaptureInput(client, Lost_OnPresetName, 0, 30.0))
	{
		Plus_Reply(client, "A name cannot be typed in chat right now. Try again in a moment.");
		return;
	}
	Plus_Reply(client, "Type a name for the preset in chat (30 seconds, up to %d characters). Type \"cancel\" to save nothing.", LOST_PRESET_NAME_MAX);
}

public void Lost_OnPresetName(int client, const char[] text, any data)
{
	if (!Plus_IsHuman(client) || text[0] == '\0' || !Lost_Ready(client))
	{
		return;
	}
	if (StrEqual(text, "cancel", false))
	{
		Plus_Reply(client, "No preset was saved.");
		return;
	}
	char name[LOST_PRESET_NAME_LEN];
	if (!Lost_CleanPresetName(text, name, sizeof(name)))
	{
		Plus_Reply(client, "That name has no letters that can be shown. No preset was saved.");
		return;
	}
	if (Lost_FindPreset(client, name) != -1)
	{
		strcopy(g_sLostPreset[client], sizeof(g_sLostPreset[]), name);
		Lost_PresetQuestion(client, "save"); // the name is in use: replace that one?
		return;
	}
	Lost_SavePreset(client, name);
	Lost_PresetsMenu(client);
}

/* ------------------------------------ menus -------------------------------- */

void Lost_PresetsMenu(int client)
{
	if (!Lost_Ready(client))
	{
		return;
	}
	Menu menu = new Menu(Menu_LostPresets);
	Titan_MenuTitle(menu, "Lost Trails -> Presets\n \n");
	menu.AddItem("#save", "Save current setup");
	char name[LOST_PRESET_NAME_LEN], info[LOST_PRESET_NAME_LEN + 1], label[160];
	char trails[LOST_POINTS][LOST_VALUE_MAX];
	int count = Lost_PresetCount(client);
	for (int i = 0; i < count; i++)
	{
		Lost_PresetName(client, i, name, sizeof(name));
		Lost_ReadPreset(client, i, trails);
		bool open;
		Lost_PresetLocked(client, trails, open);
		// The name, not the place: the list can change while the menu is open.
		Format(info, sizeof(info), ":%s", name);
		RoleMenu_Label(label, sizeof(label), name, GROUP_PLUS, open, false, TITAN_MENU_WIDTH);
		menu.AddItem(info, label);
	}
	if (count == 0)
	{
		menu.AddItem("", "You have no presets yet.", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_LostPresets(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel)
	{
		if (item == MenuCancel_ExitBack)
		{
			Lost_Menu(client, g_iLostMenuFirst[client]);
		}
	}
	else if (action == MenuAction_Select)
	{
		char info[LOST_PRESET_NAME_LEN + 1];
		menu.GetItem(item, info, sizeof(info));
		if (StrEqual(info, "#save"))
		{
			Lost_AskPresetName(client);
			return 0;
		}
		strcopy(g_sLostPreset[client], sizeof(g_sLostPreset[]), info[1]);
		Lost_PresetMenu(client);
	}
	return 0;
}

/** One preset (g_sLostPreset): load, replace or delete it. */
void Lost_PresetMenu(int client)
{
	Menu menu = new Menu(Menu_LostPreset);
	Titan_MenuTitle(menu, "Lost Trails -> Presets -> %s\n \n", g_sLostPreset[client]);
	menu.AddItem("load", "Load");
	menu.AddItem("save", "Replace with current setup");
	menu.AddItem("delete", "Delete");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_LostPreset(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel)
	{
		if (item == MenuCancel_ExitBack)
		{
			Lost_PresetsMenu(client);
		}
	}
	else if (action == MenuAction_Select)
	{
		if (!Lost_Ready(client))
		{
			return 0;
		}
		char info[8];
		menu.GetItem(item, info, sizeof(info));
		int index = Lost_FindPreset(client, g_sLostPreset[client]);
		if (index == -1)
		{
			Plus_Reply(client, "You no longer have this preset.");
		}
		else if (StrEqual(info, "load"))
		{
			Lost_LoadPreset(client, index);
		}
		else
		{
			Lost_PresetQuestion(client, info);
			return 0;
		}
		Lost_PresetsMenu(client);
	}
	return 0;
}

/** Replacing ("save") or deleting ("delete") g_sLostPreset can't be undone: ask first. */
static void Lost_PresetQuestion(int client, const char[] what)
{
	Menu menu = new Menu(Menu_LostPresetQuestion);
	if (StrEqual(what, "delete"))
	{
		Titan_MenuTitle(menu, "Delete the preset %s?\nIt can't be undone.\n \n", g_sLostPreset[client]);
		menu.AddItem("", "No, keep it");
		menu.AddItem(what, "Yes, delete it");
	}
	else
	{
		Titan_MenuTitle(menu, "Replace the preset %s?\nIt gets your current trails.\n \n", g_sLostPreset[client]);
		menu.AddItem("", "No, keep it");
		menu.AddItem(what, "Yes, replace it");
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_LostPresetQuestion(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel)
	{
		if (item == MenuCancel_ExitBack)
		{
			Lost_PresetMenu(client);
		}
	}
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof(info));
		if (info[0] == '\0')
		{
			Lost_PresetMenu(client);
			return 0;
		}
		if (!Lost_Ready(client))
		{
			return 0;
		}
		int index = Lost_FindPreset(client, g_sLostPreset[client]);
		if (index == -1)
		{
			Plus_Reply(client, "You no longer have this preset.");
		}
		else if (StrEqual(info, "save"))
		{
			Lost_SavePreset(client, g_sLostPreset[client]);
		}
		else
		{
			Lost_DeletePreset(client, index);
		}
		Lost_PresetsMenu(client);
	}
	return 0;
}
