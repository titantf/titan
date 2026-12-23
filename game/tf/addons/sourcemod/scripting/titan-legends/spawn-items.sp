// titan-legends: the legend's items (spawn.sp Spawn_Promote, larper.sp): its
// weapons and cosmetics by defindex (tf_econ_data names the entity), in the
// player's paint, style and unusual effect (#860), the bot's own wearables
// stripped, and full reserve ammo.

/** Item entity setup (titan-seasonal Seasonal_CreateHat): defindex, unique quality, level 1. */
static void Spawn_InitItem(int item, int defindex)
{
	char netClass[64];
	GetEntityNetClass(item, netClass, sizeof(netClass));
	SetEntData(item, FindSendPropInfo(netClass, "m_iItemDefinitionIndex"), defindex);
	SetEntData(item, FindSendPropInfo(netClass, "m_bInitialized"), 1);
	SetEntData(item, FindSendPropInfo(netClass, "m_iEntityLevel"), 1);
	SetEntData(item, FindSendPropInfo(netClass, "m_iEntityQuality"), 6);
	SetEntProp(item, Prop_Send, "m_bValidatedAttachedEntity", 1);
}

/** Replace the weapon of the item's slot with the item (a wearable weapon like a shield too; larper.sp too). */
void Spawn_GiveWeapon(int client, int classType, int defindex)
{
	char classname[64];
	if (!g_bEcon || !TF2Econ_GetItemClassName(defindex, classname, sizeof(classname)))
	{
		return;
	}
	TFClassType cls = view_as<TFClassType>(classType);
	int slot = Legends_WeaponSlot(classType, TF2Econ_GetItemLoadoutSlot(defindex, cls));
	if (slot == -1 || !TF2Econ_TranslateWeaponEntForClass(classname, sizeof(classname), cls))
	{
		return;
	}
	// Builders and sappers need object types set up: the stock one stays.
	if (StrEqual(classname, "tf_weapon_builder") || StrEqual(classname, "tf_weapon_sapper"))
	{
		return;
	}
	if (!Titan_CanSpawnEntity())
	{
		return;
	}
	bool wearable = StrContains(classname, "tf_wearable") == 0;
	if (wearable && g_hSDKEquipWearable == null)
	{
		return;
	}
	int item = CreateEntityByName(classname);
	if (item <= MaxClients || !IsValidEntity(item))
	{
		return;
	}
	Spawn_InitItem(item, defindex);
	DispatchSpawn(item);
	TF2_RemoveWeaponSlot(client, slot);
	if (wearable)
	{
		SDKCall(g_hSDKEquipWearable, client, item);
	}
	else
	{
		EquipPlayerWeapon(client, item);
	}
}

/** A cosmetic the legend's class can wear (head / misc slots), in the player's paint, style and unusual effect. */
void Spawn_GiveCosmetic(int client, int classType, int defindex, int paint, int style, int unusual)
{
	if (g_hSDKEquipWearable == null || !Titan_CanSpawnEntity())
	{
		return;
	}
	if (g_bEcon)
	{
		int loadout = TF2Econ_GetItemLoadoutSlot(defindex, view_as<TFClassType>(classType));
		if (loadout != 7 && loadout != 8 && loadout != 10)
		{
			return;
		}
	}
	int hat = CreateEntityByName("tf_wearable");
	if (hat <= MaxClients || !IsValidEntity(hat))
	{
		return;
	}
	Spawn_InitItem(hat, defindex);
	if (unusual > 0)
	{
		SetEntData(hat, FindSendPropInfo("CTFWearable", "m_iEntityQuality"), 5);
	}
	DispatchSpawn(hat);
	if (g_bAttrib)
	{
		Spawn_LookAttributes(hat, paint, style, unusual);
	}
	SDKCall(g_hSDKEquipWearable, client, hat);
}

/** Paint (both teams), style and unusual effect as item attributes, like a backpack item (#860). */
static void Spawn_LookAttributes(int hat, int paint, int style, int unusual)
{
	if (paint >= 0)
	{
		// 142 set item tint RGB, 261 the same for BLU.
		TF2Attrib_SetByDefIndex(hat, 142, float(paint));
		TF2Attrib_SetByDefIndex(hat, 261, float(paint));
	}
	if (style >= 0)
	{
		// 542 item style override.
		TF2Attrib_SetByDefIndex(hat, 542, float(style));
	}
	if (unusual > 0)
	{
		// 134 attach particle effect.
		TF2Attrib_SetByDefIndex(hat, 134, float(unusual));
	}
}

/**
 * The bot's own wearables (hats of the popfile, wearable weapons of its old class). A gold copy of the
 * Golden skin is left to titan-cosmetics, which takes it off when the item under it is gone (#1594).
 */
void Spawn_StripWearables(int client)
{
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "tf_wearable*")) != -1)
	{
		if (GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") == client && !TitanSkinCopy_Is(entity))
		{
			RemoveEntity(entity);
		}
	}
}

/** Full reserve ammo for every weapon of the legend (also each power tick). */
void Spawn_RefillAmmo(int client)
{
	for (int slot = 0; slot < 3; slot++)
	{
		int weapon = GetPlayerWeaponSlot(client, slot);
		if (weapon <= MaxClients || !HasEntProp(weapon, Prop_Send, "m_iPrimaryAmmoType"))
		{
			continue;
		}
		int type = GetEntProp(weapon, Prop_Send, "m_iPrimaryAmmoType");
		if (type > 0)
		{
			GivePlayerAmmo(client, 200, type, true);
		}
	}
}
