// titan-robotweapons: the Weapons menu of !loadout, "Use my own TF2 weapon"
// (#1851, own.sp), and what chat says about it. When a player picks another
// weapon in TF2's own loadout while one of ours holds that slot, chat says once
// per map why it comes back and where to switch it off.

/** The row that brings a weapon back that they let go of (lend-out.sp). */
#define OWN_TAKE_BACK "back"
#define OWN_WHERE "\x05!loadout\x01, then Weapons"

/* TF2's own weapon in each slot, and the class that was for (TitanFound_At). */
static int s_iOwnItem[(MAXPLAYERS + 1) * TITAN_FOUND_SLOTS];
static int s_iOwnClass[(MAXPLAYERS + 1) * TITAN_FOUND_SLOTS];
/* Told on this map: why TF2's loadout changes nothing; a pick held back, one bit per class. */
static bool s_bOwnToldWhy[MAXPLAYERS + 1];
static int s_iOwnToldHeld[MAXPLAYERS + 1];

void OwnMenu_Forget(int client)
{
	s_bOwnToldWhy[client] = false;
	s_iOwnToldHeld[client] = 0;
	for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
	{
		s_iOwnClass[TitanFound_At(client, slot)] = 0;
	}
}

/** Another choice for this class: chat may say again what it holds back. */
void OwnMenu_Untell(int client, int classType)
{
	s_iOwnToldHeld[client] &= ~(1 << classType);
}

/* -------------------------------- the menu -------------------------------- */

/** What fills the player's slot now, a Legend's weapon not counted. */
static OwnFill Own_Fill(int client, int slot)
{
	RobotWeaponItem item;
	return Own_FillOf(Own_Has(client, slot), Hold_Fits(client, slot), Loadout_Pick(client, slot, item),
		(TitanTf2Loadout_FindSlots(client) & TitanFound_SlotBit(slot)) != 0);
}

static void Own_SlotName(int slot, char[] name, int maxlen)
{
	static const char names[TITAN_FOUND_SLOTS][] = { "Primary", "Secondary", "Melee" };
	strcopy(name, maxlen, names[slot]);
}

/** The weapon in the slot, for a line of the menu or of chat (`painted`: in the colour of its rarity). */
static void Own_FillName(int client, int slot, bool painted, char[] name, int maxlen)
{
	RobotWeaponItem item;
	switch (Own_Fill(client, slot))
	{
		case OwnFill_Held:
		{
			item = g_Held[TitanFound_At(client, slot)];
		}
		case OwnFill_Pick:
		{
			Loadout_Pick(client, slot, item);
		}
		case OwnFill_Tf2:
		{
			strcopy(name, maxlen, painted ? "the weapon of your TF2 loadout" : "your TF2 loadout");
			return;
		}
		default:
		{
			strcopy(name, maxlen, "your own TF2 weapon");
			return;
		}
	}
	if (painted)
	{
		TitanRarity_Paint(item.rarity, item.title, name, maxlen);
	}
	else
	{
		strcopy(name, maxlen, item.title);
	}
}

/** "Weapons" of !loadout: what each slot of the class has, and one row per slot to change it. */
void Own_Menu(int client)
{
	int classType = Own_Class(client);
	if (classType < 1 || classType > OWN_CLASSES)
	{
		Titan_PrintPlain(client, "Join a team and pick a class first: weapons are for one class.");
		return;
	}
	char className[16], slotName[16], name[96], line[96], state[320], info[16], row[64];
	RobotWeapons_ClassName(classType, className, sizeof(className));
	int legend = Pickup_LegendSlots(client);
	Menu menu = new Menu(Own_OnMenu);
	for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
	{
		Own_SlotName(slot, slotName, sizeof(slotName));
		bool inLegend = (legend & TitanFound_SlotBit(slot)) != 0;
		if (inLegend)
		{
			strcopy(name, sizeof(name), "a Legend's weapon");
		}
		else
		{
			Own_FillName(client, slot, false, name, sizeof(name));
		}
		Format(line, sizeof(line), "%s: %s", slotName, name);
		TitanMenu_Fit(name, sizeof(name), line);
		Format(state, sizeof(state), "%s%s\n", state, name);
		// Switched off, and nothing they picked up since: the row switches it on again.
		bool back = Own_Has(client, slot) && !inLegend && !Hold_Fits(client, slot);
		Format(info, sizeof(info), "%d %d %d", classType, slot, back ? 0 : 1);
		Format(row, sizeof(row), "%s: %s", slotName, back ? "allow Titan weapons" : "use my own TF2 weapon");
		menu.AddItem(info, row);
	}
	if (Lend_FirstOut(client, name, sizeof(name)) != 0)
	{
		Format(line, sizeof(line), "Take back %s", name);
		TitanMenu_Fit(row, sizeof(row), line);
		menu.AddItem(OWN_TAKE_BACK, row);
	}
	Titan_MenuTitle(menu, "Loadout -> Weapons\n%s\n \n%s", className, state);
	menu.ExitBackButton = CommandExists("sm_loadout");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Own_OnMenu(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack && RobotWeapons_IsHuman(client))
	{
		FakeClientCommand(client, "sm_loadout");
	}
	else if (action == MenuAction_Select && RobotWeapons_IsHuman(client))
	{
		char info[16], parts[3][8];
		menu.GetItem(item, info, sizeof(info));
		if (StrEqual(info, OWN_TAKE_BACK))
		{
			RequestFrame(Own_TakeBackFrame, GetClientUserId(client));
			return 0;
		}
		ExplodeString(info, " ", parts, sizeof(parts), sizeof(parts[]));
		DataPack pack = new DataPack();
		pack.WriteCell(GetClientUserId(client));
		pack.WriteCell(StringToInt(parts[0]));
		pack.WriteCell(StringToInt(parts[1]));
		pack.WriteCell(StringToInt(parts[2]));
		RequestFrame(Own_ChooseFrame, pack);
	}
	return 0;
}

/** The frame after the key press (as LetGo_DropFrame). */
public void Own_ChooseFrame(any data)
{
	DataPack pack = view_as<DataPack>(data);
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	int classType = pack.ReadCell();
	int slot = pack.ReadCell();
	bool own = pack.ReadCell() != 0;
	delete pack;
	if (!RobotWeapons_IsHuman(client))
	{
		return;
	}
	if (Own_Class(client) == classType) // else they changed class with the menu open
	{
		Own_Choose(client, classType, slot, own);
	}
	Own_Menu(client);
}

public void Own_TakeBackFrame(any userId)
{
	int client = GetClientOfUserId(userId);
	if (!RobotWeapons_IsHuman(client))
	{
		return;
	}
	char title[96];
	int serial = Lend_FirstOut(client, title, sizeof(title));
	if (serial == 0 || !Lend_Recall(client, serial))
	{
		Titan_PrintPlain(client, "It is back with you already.");
	}
	Own_Menu(client);
}

static void Own_Choose(int client, int classType, int slot, bool own)
{
	if (Own_IsLoading(client))
	{
		Titan_PrintPlain(client, "Your choices are still loading. Try again in a moment.");
		return;
	}
	char className[16], slotName[16];
	RobotWeapons_ClassName(classType, className, sizeof(className));
	Own_SlotName(slot, slotName, sizeof(slotName));
	if (!own)
	{
		Own_Set(client, classType, slot, false, "menu");
		Titan_PrintPlain(client, "%s of your %s: Titan weapons are allowed again, from your next resupply.", slotName, className);
		return;
	}
	bool had = Own_Has(client, slot);
	int stands = Own_Standing(client, slot);
	Own_Set(client, classType, slot, true, "menu");
	if (!Own_TakeOff(client, slot, stands))
	{
		Own_Set(client, classType, slot, had, "menu");
		Titan_PrintPlain(client, "There is no room for a weapon on the ground right now. Try again in a moment.");
		return;
	}
	Titan_PrintPlain(client, "%s of your %s: you use \x05your own TF2 weapon\x01 %s. %s it until you change it in " ... OWN_WHERE ... ".",
		slotName, className, IsPlayerAlive(client) ? "now" : "from your next spawn",
		Own_IsOnAccount(client) ? "Every titan.tf server remembers" : "This server remembers");
}

/** The entity of our own or titan-tf2loadout's weapon in the slot, 0 for one worn there (boots, a shield), -1 for none of them. */
static int Own_Standing(int client, int slot)
{
	int weapon = GetPlayerWeaponSlot(client, slot);
	if (weapon != -1 && Loadout_Weapon(client, slot) == weapon)
	{
		return weapon;
	}
	if (Own_Fill(client, slot) != OwnFill_Tf2)
	{
		return -1;
	}
	return weapon == -1 ? 0 : weapon;
}

/** What Titan put in the slot goes now, and the player has their own weapon. False when it could not. */
static bool Own_TakeOff(int client, int slot, int stands)
{
	if (Hold_Has(client, slot) && Hold_Fits(client, slot))
	{
		return Hold_IsBreaking(client, slot) || Own_PutAway(client, TitanFound_SlotBit(slot));
	}
	if (!IsPlayerAlive(client))
	{
		return true;
	}
	if ((Pickup_LegendSlots(client) & TitanFound_SlotBit(slot)) != 0)
	{
		if (!Pickup_LegendDown(client, slot))
		{
			return false;
		}
		Hold_OwnBack(client, -1, false);
		Titan_SwitchToSlot(client, slot);
		return true;
	}
	if (stands > MaxClients)
	{
		Loadout_OnSlotTaken(client, slot);
		Hold_Restore(client, stands, false);
	}
	else if (stands == 0)
	{
		TitanFound_ClearSlot(client, slot);
		Hold_OwnBack(client, -1, false);
	}
	return true;
}

/* ---------------------------------- chat ---------------------------------- */

/**
 * TF2 gave the player their own loadout, ours come in a moment. When they changed
 * a weapon in TF2 and one of ours takes that slot, say so once per map. When
 * "use my own" holds back what they picked on the site, once per class and map.
 */
void Own_OnInventory(int client)
{
	int classType = Own_Class(client);
	if (classType < 1 || classType > OWN_CLASSES)
	{
		return;
	}
	RobotWeaponItem item;
	char slotName[16], name[TITAN_PAINTED_BYTES];
	for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
	{
		int at = TitanFound_At(client, slot);
		int weapon = GetPlayerWeaponSlot(client, slot);
		int now = weapon == -1 ? -1 : GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
		bool changed = Own_IsChanged(s_iOwnClass[at], s_iOwnItem[at], classType, now);
		s_iOwnClass[at] = classType;
		s_iOwnItem[at] = now;
		Own_SlotName(slot, slotName, sizeof(slotName));
		if (changed && !s_bOwnToldWhy[client] && Own_Fill(client, slot) != OwnFill_Own)
		{
			s_bOwnToldWhy[client] = true;
			Own_FillName(client, slot, true, name, sizeof(name));
			Titan_PrintPlain(client, "You changed your %s in TF2, but %s takes that slot. To use your own TF2 weapon: " ... OWN_WHERE ... ".", slotName, name);
		}
		if (Own_Has(client, slot) && (s_iOwnToldHeld[client] & (1 << classType)) == 0 && Loadout_Active()
			&& Pvp_Off() == PvpOff_None && Loadout_Find(client, slot, item))
		{
			s_iOwnToldHeld[client] |= 1 << classType;
			TitanRarity_Paint(item.rarity, item.title, name, sizeof(name));
			Titan_PrintPlain(client, "You use your own TF2 weapon, not %s from your Game loadout. To change that: " ... OWN_WHERE ... ".", name);
		}
	}
}

/** The player dropped a weapon of their own: it stays theirs, and how they have it again. */
void Own_TellDropped(int client)
{
	char title[96];
	if (Lend_FirstOut(client, title, sizeof(title)) == 0)
	{
		return;
	}
	RobotWeaponItem item;
	bool picked = false;
	for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
	{
		picked = picked || (!Own_Has(client, slot) && Loadout_Active() && Loadout_Find(client, slot, item) && Drop_HasCopy(item.copy));
	}
	Titan_PrintPlain(client, "It stays yours; a teammate can only borrow it. Want it back? Type \x05!dropweapon\x01%s.",
		picked ? ", or wait for your next spawn or resupply" : "");
}

/** !dropweapon with a weapon of the player's TF2 loadout on titan.tf out, which can not be dropped. True when that was it. */
bool Own_TellNotDropped(int client)
{
	int active = IsPlayerAlive(client) ? GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon") : -1;
	for (int slot = 0; active != -1 && slot < TITAN_FOUND_SLOTS; slot++)
	{
		if (GetPlayerWeaponSlot(client, slot) == active && Own_Standing(client, slot) == active)
		{
			Titan_PrintPlain(client, "That weapon is from your TF2 loadout on titan.tf and can't be dropped. To use your own TF2 weapon: " ... OWN_WHERE ... ".");
			return true;
		}
	}
	return false;
}
