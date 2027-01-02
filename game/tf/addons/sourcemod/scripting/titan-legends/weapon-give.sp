// titan-legends: a legend's signature weapon is made for the player who holds it
// (weapon-hold.sp), with its stats, x1000 (#1601) and MvM upgrades (#1647), and
// made again in the same frame when TF2 took it away (titan/keep-weapon, #7007). Also what a drop of it is
// (weapon-drop.sp): its stats and its name.

/* ------------------------------ giving them ------------------------------- */

/** The weapon as it is made for its class. False when no player can hold it (or tf_econ_data is missing). */
bool WeaponHold_Spec(const LegendWeaponItem item, LegendWeaponSpec spec)
{
	TFClassType cls = view_as<TFClassType>(item.classType);
	if (!g_bEcon || !TF2Econ_GetItemClassName(item.defindex, spec.classname, sizeof(LegendWeaponSpec::classname))
		|| !TF2Econ_TranslateWeaponEntForClass(spec.classname, sizeof(LegendWeaponSpec::classname), cls)
		|| !LegendWeapon_IsHoldable(spec.classname))
	{
		return false;
	}
	spec.slot = Legends_WeaponSlot(item.classType, TF2Econ_GetItemLoadoutSlot(item.defindex, cls));
	return TitanFound_IsSlot(spec.slot);
}

/** The very stats the weapon had on the Legend, and the powers its tier gives. */
static void WeaponHold_OwnStats(int item, const LegendWeaponItem held)
{
	for (int i = 0; i < held.attrCount; i++)
	{
		TF2Attrib_SetByDefIndex(item, held.attrs[i], held.values[i]);
	}
	TitanPowers_Put(item, held.defindex, held.tier, held.robot);
}

/** The legend's weapon with its stats in the player's slot; -1 if it could not be made. */
int WeaponHold_Give(int client, const LegendWeaponItem held, LegendWeaponSpec spec)
{
	if (!g_bAttrib || !Titan_CanSpawnEntity() || !IsPlayerAlive(client) || !WeaponHold_Spec(held, spec))
	{
		return -1;
	}
	int item = CreateEntityByName(spec.classname);
	if (item <= MaxClients || !IsValidEntity(item))
	{
		return -1;
	}
	char netClass[64];
	GetEntityNetClass(item, netClass, sizeof(netClass));
	SetEntData(item, FindSendPropInfo(netClass, "m_iItemDefinitionIndex"), held.defindex);
	SetEntData(item, FindSendPropInfo(netClass, "m_bInitialized"), 1);
	SetEntData(item, FindSendPropInfo(netClass, "m_iEntityLevel"), 100);
	SetEntData(item, FindSendPropInfo(netClass, "m_iEntityQuality"), 5);
	SetEntProp(item, Prop_Send, "m_bValidatedAttachedEntity", 1);
	DispatchSpawn(item);
	WeaponHold_OwnStats(item, held);

	TitanFound_ClearSlot(client, spec.slot);
	EquipPlayerWeapon(client, item);
	// TF2 may have put upgrades bought for this item number on it already (a resupply, #1647). Back to its own
	// stats, so TitanMvm_Carry puts each on once: twice went over TF2's limit, and that part was paid back.
	TF2Attrib_RemoveAll(item);
	WeaponHold_OwnStats(item, held);
	TitanX1000_Boost(client, item);   // #1601
	TitanMvm_Carry(client, item);     // #1647, on top of all its own stats
	if (HasEntProp(item, Prop_Send, "m_iPrimaryAmmoType"))
	{
		int type = GetEntProp(item, Prop_Send, "m_iPrimaryAmmoType");
		if (type >= 0)
		{
			GivePlayerAmmo(client, 999, type, true);
		}
	}
	return item;
}

/** Its name in chat, on the screen and in the inventory: "Legend V · Leeroy's Huntsman". */
void WeaponHold_Title(const Legend legend, LegendWeaponItem item)
{
	char owner[96], kind[32];
	LegendWeaponSpec spec;
	WeaponHold_Spec(item, spec);
	TitanFound_KindName(spec.classname, kind, sizeof(kind));
	Legends_Title(legend, owner, sizeof(owner));
	TitanFound_Title(owner, kind, item.title, sizeof(LegendWeaponItem::title));
}

/** The stats of `item`: those of the same weapon on `robot`, else the fixed ones (LegendWeapon_Stats). */
void WeaponHold_FillStats(int robot, LegendWeaponItem item)
{
	int count = -1;
	for (int slot = 0; robot != 0 && slot <= 2 && count < 0; slot++)
	{
		int weapon = GetPlayerWeaponSlot(robot, slot);
		if (weapon > MaxClients && Titan_GetWeaponIndex(weapon) == item.defindex)
		{
			count = TitanFound_ReadStats(weapon, item.attrs, item.values, TITAN_FOUND_STATS_MAX);
		}
	}
	LegendWeaponSpec spec;
	if (count < 0 && WeaponHold_Spec(item, spec))
	{
		count = LegendWeapon_Stats(item.power == LegendPower_ArrowVolley, StrEqual(spec.classname, "tf_weapon_medigun"),
			item.attrs, item.values, TITAN_FOUND_STATS_MAX);
	}
	item.attrCount = TitanFound_AddLook(item.attrs, item.values, count < 0 ? 0 : count, TITAN_FOUND_ATTRS_MAX, 1); // team shine
}

/* ----------------------------- with every kit ----------------------------- */

/** TF2 hands the player a kit: which of the legend weapons they have stay (titan/keep-weapon). */
public void WeaponHold_OnKeep(int client)
{
	for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
	{
		int weapon = WeaponHold_Weapon(client, slot);
		if (weapon != -1)
		{
			TitanKeep_Say(client, weapon, WeaponHold_Fits(client, slot));
		}
	}
}

/** TF2 gave the player their kit (spawn, resupply, upgrade): the legend weapons that went with it are back at once (same class only). */
public void WeaponHold_OnInventory(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (WeaponHold_IsHolder(client) && IsPlayerAlive(client))
	{
		WeaponHold_Return(client, TitanKeep_Begin(client));
	}
}

/** The legend weapons the player does not have any more are made again; slot `out` is in their hands. */
static void WeaponHold_Return(int client, int out)
{
	WeaponHold_UncarryGone(client);
	if (WeaponHold_GiveBack(client))
	{
		TitanKeep_BackInHands(client, out);
	}
	WeaponHold_Carry(client, false);
	WeaponHold_CarryPowers(client, false);
}

/**
 * titan-mvm refunded the player's upgrades, and their weapons' own stats went
 * with them: new ones at once, with no free ammo.
 */
public void TitanMvm_OnUpgradesRefunded(int client)
{
	if (WeaponHold_IsHolder(client) && IsPlayerAlive(client))
	{
		TitanAmmo ammo;
		TitanAmmo_Save(client, ammo);
		int out = TitanKeep_SlotOut(client);
		WeaponHold_ForgetEntities(client);
		WeaponHold_Return(client, out);
		TitanAmmo_Return(client, ammo);
	}
}
