// titan-cosmetics: the skin changer (legacy titan/misc/skin.sp, §16 rows
// 3–12). One model per class; free skins for everyone, Titan+ skins and
// "Random" for Titan+. The choice is saved with `cosmetics.set {kind:"skin",
// class, value}` (the server rejects unknown classes instead of writing the
// scout column). As in the legacy plugin the model is applied when the player
// switches back to that class (bonemerge), and re-applied on resupply.

bool g_bSkinApplied[MAXPLAYERS + 1];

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
	g_bSkinApplied[client] = false;
}

int Skin_ClassIndex(int client)
{
	int cls = view_as<int>(TF2_GetPlayerClass(client));
	return (cls >= 1 && cls <= 9) ? cls : 1;
}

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
	Menu menu = new Menu(Menu_Skins);
	menu.SetTitle("Skin Changer\n \n");
	char current[SKIN_VALUE_MAX];
	strcopy(current, sizeof(current), g_sSkins[client][Skin_ClassIndex(client)]);
	bool none = current[0] == '\0';
	menu.AddItem(":", none ? "Default ✓\n \nFree Skins" : "Default\n \nFree Skins", none ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	char label[192], info[192];
	int last = sizeof(g_sSkinFree) - 1;
	for (int i = 0; i < sizeof(g_sSkinFree); i++)
	{
		bool selected = StrEqual(current, g_sSkinFree[i]);
		Format(label, sizeof(label), "%s%s%s", g_sSkinFreeNames[i], selected ? " ✓" : "", i == last ? "\n \nTitan Plus Skins" : "");
		Format(info, sizeof(info), "%s:%s", g_sSkinFree[i], g_sSkinFreeNames[i]);
		menu.AddItem(info, label, selected ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	}
	bool plus = g_Cos[client].plus;
	bool random = StrEqual(current, "Random");
	menu.AddItem("Random:Random", random ? "Random ✓" : "Random", (plus && !random) ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	for (int i = 0; i < sizeof(g_sSkinPlus); i++)
	{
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
		ExplodeString(info, ":", parts, sizeof(parts), sizeof(parts[]));
		Skin_Set(client, parts[0], parts[1]);
		Skin_Menu(client, menu.Selection);
	}
	return 0;
}

void Skin_Set(int client, const char[] model, const char[] name)
{
	int cls = Skin_ClassIndex(client);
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
	Cosmetics_Reply(client, "Changes will be reflected the next time you switch back to this class. Switching classes is required as it will properly bonemerge the skin to your player model.");
}

/** Legacy Skin_ChangeClass → Client_ApplySkin: custom model with class animations. */
void Skin_OnChangeClass(int client)
{
	if (Cosmetics_NoSkinMode() || Cosmetics_BossMode() || !IsPlayerAlive(client) || GetClientTeam(client) < 2)
	{
		return;
	}
	char model[SKIN_VALUE_MAX];
	strcopy(model, sizeof(model), g_sSkins[client][Skin_ClassIndex(client)]);
	if (model[0] == '\0')
	{
		SetVariantString("");
		AcceptEntityInput(client, "SetCustomModel");
		return;
	}
	if (StrEqual(model, "Random"))
	{
		strcopy(model, sizeof(model), g_sSkinPlus[GetRandomInt(0, sizeof(g_sSkinPlus) - 1)]);
	}
	PrecacheModel(model, true);
	SetVariantString(model);
	AcceptEntityInput(client, "SetCustomModel");
	SetEntProp(client, Prop_Send, "m_bUseClassAnimations", 1);
	g_bSkinApplied[client] = true;
}

/** Legacy Skin_PIA: body colour on every resupply, the skin wearable once applied. */
void Skin_OnInventory(int client)
{
	if (Cosmetics_NoSkinMode() || !IsPlayerAlive(client) || GetClientTeam(client) < 2)
	{
		return;
	}
	if (Cosmetics_BossMode() && GetClientTeam(client) == view_as<int>(TFTeam_Blue))
	{
		return;
	}
	if (GetEntProp(client, Prop_Send, "m_bInUpgradeZone") == 0)
	{
		Titan_ColorBody(client, g_Cos[client].bodyR, g_Cos[client].bodyG, g_Cos[client].bodyB, 255);
	}
	if (!g_bSkinApplied[client])
	{
		return;
	}
	char model[SKIN_VALUE_MAX];
	strcopy(model, sizeof(model), g_sSkins[client][Skin_ClassIndex(client)]);
	if (model[0] == '\0')
	{
		SetVariantString("");
		AcceptEntityInput(client, "SetCustomModel");
		return;
	}
	if (StrEqual(model, "Random"))
	{
		int pick = GetRandomInt(0, sizeof(g_sSkinFree) + sizeof(g_sSkinPlus) - 1);
		if (pick < sizeof(g_sSkinFree))
		{
			strcopy(model, sizeof(model), g_sSkinFree[pick]);
		}
		else
		{
			strcopy(model, sizeof(model), g_sSkinPlus[pick - sizeof(g_sSkinFree)]);
		}
	}
	if (g_hSDKEquipWearable == null || !Cosmetics_HasTF2Items())
	{
		return;
	}
	Handle item = TF2Items_CreateItem(OVERRIDE_ALL | FORCE_GENERATION);
	TF2Items_SetClassname(item, "tf_wearable");
	TF2Items_SetItemIndex(item, 30601);
	TF2Items_SetQuality(item, 6);
	TF2Items_SetLevel(item, 1);
	int wearable = TF2Items_GiveNamedItem(client, item);
	delete item;
	if (wearable <= MaxClients || !IsValidEntity(wearable))
	{
		return;
	}
	SDKCall(g_hSDKEquipWearable, client, wearable);
	SetEntProp(client, Prop_Send, "m_nRenderFX", 6);
	SetEntProp(wearable, Prop_Data, "m_nModelIndexOverrides", PrecacheModel(model, true));
	SetEntProp(wearable, Prop_Send, "m_bValidatedAttachedEntity", 1);
}
