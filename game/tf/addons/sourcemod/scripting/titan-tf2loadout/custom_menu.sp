// titan-tf2loadout: the "Custom weapons" page of !tf2loadout (titantf/titan#886): the custom weapons of the class the
// player is, by slot, and a row that takes a choice back. !tf2loadout has the page only while titan_custom_weapons is on
// and the class has one.

/* The class each player's open page is for. */
static int s_iCustomClass[MAXPLAYERS + 1];

/** There is a custom weapon for this class now. */
bool Menu_HasCustom(int classType)
{
	CustomWeapon weapon;
	int count = Custom_Count();
	for (int number = 1; number <= count; number++)
	{
		if (Custom_Get(number, weapon) && weapon.classType == classType)
		{
			return true;
		}
	}
	return false;
}

/** `first`: the row at the top, so the page stays where it was after a pick. */
void Menu_ShowCustom(int client, int classType, int first = 0)
{
	s_iCustomClass[client] = classType;
	Menu_CustomPage(client, classType).DisplayAt(client, first, MENU_TIME_FOREVER);
}

/** The page with its rows; the caller shows it. */
Menu Menu_CustomPage(int client, int classType)
{
	Menu menu = new Menu(Menu_OnCustom);
	Titan_MenuTitle(menu, "TF2 Loadouts -> Custom weapons\nTF2 weapons with other stats");
	int count = Custom_Count();
	for (int slot = 0; slot < CUSTOM_SLOTS; slot++)
	{
		char kind[24], text[96], row[80], info[8];
		int chosen = Custom_Chosen(client, classType, slot);
		Slots_Name(Rand_SlotKind(slot), 0, kind, sizeof(kind));
		for (int number = 1; number <= count; number++)
		{
			CustomWeapon weapon;
			if (!Custom_Get(number, weapon) || weapon.classType != classType || weapon.slot != slot)
			{
				continue;
			}
			FormatEx(text, sizeof(text), "%s: %s", kind, weapon.name);
			TitanMenu_Fit(row, sizeof(row), text, number == chosen ? TITAN_MENU_WIDTH - 9 : TITAN_MENU_WIDTH);
			if (number == chosen)
			{
				StrCat(row, sizeof(row), " (in use)");
			}
			menu.AddItem(weapon.id, row);
		}
		if (chosen != 0)
		{
			FormatEx(info, sizeof(info), "-%d", slot); // no weapon starts with -
			FormatEx(row, sizeof(row), "%s: no custom weapon", kind);
			menu.AddItem(info, row);
		}
	}
	menu.ExitBackButton = true;
	return menu;
}

public int Menu_OnCustom(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack && Tf2L_IsHuman(client))
	{
		FakeClientCommand(client, "sm_tf2loadout");
	}
	else if (action == MenuAction_Select)
	{
		char info[CUSTOM_ID];
		menu.GetItem(item, info, sizeof(info));
		if (Menu_PickCustom(client, s_iCustomClass[client], info))
		{
			Menu_ShowCustom(client, s_iCustomClass[client], menu.Selection);
		}
	}
	return 0;
}

/** `info`: of a row of the page. False when there is no page to go back to. */
bool Menu_PickCustom(int client, int classType, const char[] info)
{
	char kind[24];
	CustomWeapon weapon;
	if (Custom_Count() == 0)
	{
		Titan_PrintToChat(client, "Custom weapons are off on this server now.");
		return false;
	}
	if (info[0] == '-')
	{
		int slot = StringToInt(info[1]);
		Custom_Choose(client, classType, slot, "");
		Slots_Name(Rand_SlotKind(slot), 0, kind, sizeof(kind));
		Titan_PrintToChat(client, "%s: no custom weapon from your next spawn or resupply.", kind);
		return true;
	}
	if (!Custom_Get(Custom_Find(classType, info), weapon))
	{
		Titan_PrintToChat(client, "That weapon is not on this server any more.");
		return true;
	}
	Custom_Choose(client, classType, weapon.slot, weapon.id);
	Titan_PrintToChat(client, "\x05%s\x01: you get it at your next spawn or resupply. %s", weapon.name, weapon.about);
	if (!Tf2L_FillsSlot(weapon.slot, TitanOwnWeapon_Slots(client)))
	{
		Titan_PrintToChat(client, "You use your own TF2 weapon in that slot. Change that in \x05!loadout\x01, Weapons.");
	}
	return true;
}
