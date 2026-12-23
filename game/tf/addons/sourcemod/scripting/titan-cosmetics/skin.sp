// titan-cosmetics: the skin changer menu (legacy titan/misc/skin.sp, §16 rows
// 3–12). One model per class; free skins for everyone, Titan+ skins and
// "Random" for Titan+. The choice is saved with `cosmetics.set {kind:"skin",
// class, value}` (the server rejects unknown classes instead of writing the
// scout column). The menu lists only the skins that fit the current class
// (Skin_Fits, skin_data.sp): a skin built on another class's skeleton moved
// wrongly on it (#716). A pick or a clear shows at once, on the current class,
// without a respawn (skin_apply.sp). "Golden" (#1346) and "Ice" (#1487), Titan+
// and every class, are no menu model paths: the class's own statue models, with
// hats and weapons to match (skin_statue.sp).

#define SKIN_GOLDEN "Golden"
#define SKIN_ICE "Ice"
/** The statue skins: indexes of the g_*Statue* tables. */
#define STATUE_GOLD 0
#define STATUE_ICE 1

char g_sStatueSkin[][] = { SKIN_GOLDEN, SKIN_ICE };
/** What hats and weapons are tinted (skin_copy.sp). */
int g_iStatueTint[][] = { { 255, 196, 48 }, { 120, 190, 255 } };

void Skin_Init()
{
	static const char aliases[][] = { "sm_mm", "sm_model", "sm_models", "sm_skin", "sm_skins", "sm_char", "sm_character", "sm_characters" };
	for (int i = 0; i < sizeof(aliases); i++)
	{
		RegConsoleCmd(aliases[i], Command_Skins, "Open the skin changer");
	}
}

void Skin_Reset(int client)
{
	SkinApply_Reset(client);
}

/**
 * The saved skin of the current class when the menu still offers it on that
 * class, else "" (default). A skin that is not on the menu or does not fit the
 * class (#716) is not applied to players who had saved it.
 */
void Skin_Current(int client, char[] model, int size)
{
	int cls = Skin_ClassIndex(client);
	strcopy(model, size, g_sSkins[client][cls]);
	if (model[0] == '\0' || Skin_IsSpecial(model))
	{
		return;
	}
	if (!Skin_Fits(model, cls))
	{
		model[0] = '\0';
	}
}

/** "Random" or a statue skin: a menu value that is not a model path. */
bool Skin_IsSpecial(const char[] model)
{
	return StrEqual(model, "Random") || Skin_Statue(model) != -1;
}

/** STATUE_GOLD, STATUE_ICE, or -1 for any other skin. */
int Skin_Statue(const char[] model)
{
	for (int i = 0; i < sizeof(g_sStatueSkin); i++)
	{
		if (StrEqual(model, g_sStatueSkin[i]))
		{
			return i;
		}
	}
	return -1;
}

/** The skeleton class of a listed skin, 0 for its own, -1 when it is not listed. */
int Skin_NativeClass(const char[] model, bool &plus)
{
	for (int i = 0; i < sizeof(g_sSkinFree); i++)
	{
		if (StrEqual(model, g_sSkinFree[i], false))
		{
			plus = false;
			return g_iSkinFreeClass[i];
		}
	}
	for (int i = 0; i < sizeof(g_sSkinPlus); i++)
	{
		if (StrEqual(model, g_sSkinPlus[i], false))
		{
			plus = true;
			return g_iSkinPlusClass[i];
		}
	}
	return -1;
}

/** The menu offers this skin on this class: a free skin on its own class, a Titan+ skin on any, a fitted one where it has its model. */
bool Skin_Fits(const char[] model, int cls)
{
	int fitted = SkinFitted_Kind(model);
	if (fitted != -1)
	{
		return SkinFitted_Ready(fitted, cls);
	}
	bool plus = false;
	int skeleton = Skin_NativeClass(model, plus);
	return skeleton != -1 && (plus || skeleton == cls);
}

/** The skin is built on this class's skeleton, so it can be merged onto the class model's bones. */
bool Skin_BonesMatch(const char[] model, int cls)
{
	bool plus = false;
	return Skin_NativeClass(model, plus) == cls || SkinFitted_IsModelOf(model, cls);
}

/** The player's class, 1 (Scout) when it has none yet: a player still connecting has no entity to read. */
int Skin_ClassIndex(int client)
{
	if (client < 1 || client > MaxClients || !IsClientInGame(client))
	{
		return 1;
	}
	int cls = view_as<int>(TF2_GetPlayerClass(client));
	return (cls >= 1 && cls <= 9) ? cls : 1;
}

/** "Random": one of the skins that fit the class, free or Titan+. False when none fits. */
bool Skin_PickRandom(int cls, char[] model, int size)
{
	int fits[sizeof(g_sSkinFree) + sizeof(g_sSkinPlus)];
	int count = 0;
	for (int i = 0; i < sizeof(g_sSkinFree); i++)
	{
		if (Skin_Fits(g_sSkinFree[i], cls))
		{
			fits[count++] = i;
		}
	}
	for (int i = 0; i < sizeof(g_sSkinPlus); i++)
	{
		if (Skin_Fits(g_sSkinPlus[i], cls))
		{
			fits[count++] = sizeof(g_sSkinFree) + i;
		}
	}
	if (count == 0)
	{
		return false;
	}
	int pick = fits[GetRandomInt(0, count - 1)];
	if (pick < sizeof(g_sSkinFree))
	{
		strcopy(model, size, g_sSkinFree[pick]);
	}
	else
	{
		strcopy(model, size, g_sSkinPlus[pick - sizeof(g_sSkinFree)]);
	}
	return true;
}

/** The menu row of the "Skin Covers Weapons" switch (skin_weapons.sp), told apart from a skin's "path:name". */
#define SKIN_WEAPONS_ROW "#weapons"

public Action Command_Skins(int client, int args)
{
	if (!Cosmetics_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (TF2_GetPlayerClass(client) == TFClass_Unknown)
	{
		Cosmetics_Reply(client, "Your current class is not valid for updating your skin. Please join a team and respawn.");
		return Plugin_Handled;
	}
	if (Cosmetics_NoSkinMode())
	{
		Cosmetics_Reply(client, "This gamemode does not support skins. Skins will not appear while playing in this gamemode.");
	}
	if (Cosmetics_BossMode())
	{
		Cosmetics_Reply(client, "This gamemode does not support skins as boss. Skins will not appear while playing as BOSS in this gamemode.");
	}
	Skin_Menu(client, 0);
	return Plugin_Handled;
}

void Skin_Menu(int client, int position)
{
	int cls = Skin_ClassIndex(client);
	Menu menu = new Menu(Menu_Skins);
	Titan_MenuTitle(menu, "Skin Changer (%s)\n \n", g_sClassNames[cls]);
	char current[SKIN_VALUE_MAX];
	Skin_Current(client, current, sizeof(current));
	bool none = current[0] == '\0';
	menu.AddItem(":", none ? "Default ✓\n \nFree Skins" : "Default\n \nFree Skins", none ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	int last = -1;
	for (int i = 0; i < sizeof(g_sSkinFree); i++)
	{
		if (Skin_Fits(g_sSkinFree[i], cls))
		{
			last = i;
		}
	}
	char label[192], info[192];
	for (int i = 0; i <= last; i++)
	{
		if (!Skin_Fits(g_sSkinFree[i], cls))
		{
			continue;
		}
		bool selected = StrEqual(current, g_sSkinFree[i]);
		Format(label, sizeof(label), "%s%s%s", g_sSkinFreeNames[i], selected ? " ✓" : "", i == last ? "\n \nTitan Plus Skins" : "");
		Format(info, sizeof(info), "%s:%s", g_sSkinFree[i], g_sSkinFreeNames[i]);
		menu.AddItem(info, label, selected ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	}
	bool plus = g_Cos[client].plus;
	bool random = StrEqual(current, "Random");
	menu.AddItem("Random:Random", random ? "Random ✓" : "Random", (plus && !random) ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	for (int i = 0; i < sizeof(g_sStatueSkin); i++)
	{
		bool selected = StrEqual(current, g_sStatueSkin[i]);
		Format(label, sizeof(label), "%s%s", g_sStatueSkin[i], selected ? " ✓" : "");
		Format(info, sizeof(info), "%s:%s", g_sStatueSkin[i], g_sStatueSkin[i]);
		menu.AddItem(info, label, (plus && !selected) ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	}
	Format(label, sizeof(label), "Skin Covers Weapons: %s", SkinWeapons_On(client) ? "On" : "Off");
	menu.AddItem(SKIN_WEAPONS_ROW, label, plus ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	for (int i = 0; i < sizeof(g_sSkinPlus); i++)
	{
		if (!Skin_Fits(g_sSkinPlus[i], cls))
		{
			continue;
		}
		bool selected = StrEqual(current, g_sSkinPlus[i]);
		Format(label, sizeof(label), "%s%s", g_sSkinPlusNames[i], selected ? " ✓" : "");
		Format(info, sizeof(info), "%s:%s", g_sSkinPlus[i], g_sSkinPlusNames[i]);
		menu.AddItem(info, label, (plus && !selected) ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = false;
	if (position > 0)
	{
		menu.DisplayAt(client, position, MENU_TIME_FOREVER);
	}
	else
	{
		menu.Display(client, MENU_TIME_FOREVER);
	}
}

public int Menu_Skins(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[192], parts[2][SKIN_VALUE_MAX];
		menu.GetItem(item, info, sizeof(info));
		if (StrEqual(info, SKIN_WEAPONS_ROW))
		{
			SkinWeapons_Toggle(client);
		}
		else
		{
			ExplodeString(info, ":", parts, sizeof(parts), sizeof(parts[]));
			Skin_Set(client, parts[0], parts[1]);
		}
		Skin_Menu(client, menu.Selection);
	}
	return 0;
}

void Skin_Set(int client, const char[] model, const char[] name)
{
	int cls = Skin_ClassIndex(client);
	if (model[0] != '\0' && !Skin_IsSpecial(model) && !Skin_Fits(model, cls))
	{
		Cosmetics_Reply(client, "That skin does not fit %s.", g_sClassNames[cls]);
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("kind", "skin");
	payload.SetString("class", g_sClassKeys[cls]);
	payload.SetString("value", model);
	JSONObject patch = new JSONObject();
	patch.SetString(g_sClassKeys[cls], model);
	bool ok = Cosmetics_Emit(client, payload, "cosmetics.skins", patch);
	delete payload;
	delete patch;
	if (!ok)
	{
		Cosmetics_Reply(client, "Your skin could not be saved right now.");
		return;
	}
	strcopy(g_sSkins[client][cls], SKIN_VALUE_MAX, model);
	if (model[0] == '\0')
	{
		Cosmetics_Reply(client, "Removed skin for %s.", g_sClassNames[cls]);
	}
	else
	{
		Cosmetics_Reply(client, "Changed skin to \"%s\" for %s.", name, g_sClassNames[cls]);
	}
	// On (or off) now, on the current class; a dead, disguised or cloaked player gets it once that ends.
	SkinApply_Refresh(client, true);
	if (model[0] == '\0' || SkinApply_Showing(client))
	{
		return;
	}
	if (!IsPlayerAlive(client))
	{
		Cosmetics_Reply(client, "It shows on %s when you spawn.", g_sClassNames[cls]);
	}
	else if (SkinApply_SpyHides(client))
	{
		Cosmetics_Reply(client, "It shows when your disguise or cloak ends.");
	}
	else if (SkinApply_Allowed(client) && SkinApply_ForeignModel(client))
	{
		Cosmetics_Reply(client, "It shows on your next spawn: another model is on you right now.");
	}
}

/** A pick saved on the website shows at once too, when it changed the skin of the current class. */
void Skin_OnReload(int client, const char[] before)
{
	char after[SKIN_VALUE_MAX];
	Skin_Current(client, after, sizeof(after));
	if (!StrEqual(before, after))
	{
		SkinApply_Refresh(client, true);
	}
}

/** Legacy Skin_PIA + Client_ApplySkin: body colour and the skin of the current class on every spawn and resupply. */
void Skin_OnInventory(int client)
{
	SkinCopy_RemoveFor(client, SKIN_END_LOADOUT);
	if (SkinApply_Allowed(client) && GetEntProp(client, Prop_Send, "m_bInUpgradeZone") == 0)
	{
		Titan_ColorBody(client, g_Cos[client].bodyR, g_Cos[client].bodyG, g_Cos[client].bodyB, 255);
	}
	SkinApply_Refresh(client, true);
}
