// titan-tf2loadout: the "Random slots" page of !tf2loadout (#2285): each random
// slot of the class the player is, with the item they have now and how many it
// picks from. Slots are set to random on titan.tf.

/** The player has a random slot in the loadout they use for this class. */
bool Menu_HasRandom(int client, int classType)
{
	Tf2Loadout loadout;
	if (!Fetch_Loadout(client, classType, loadout))
	{
		return false;
	}
	int count = Fetch_RandomCount(client);
	for (int i = 0; i < count; i++)
	{
		Tf2Random slot;
		Fetch_GetRandom(client, i, slot);
		if (slot.classType == classType)
		{
			return true;
		}
	}
	return false;
}

void Menu_ShowRandom(int client, int classType)
{
	Menu menu = new Menu(Menu_OnRandom);
	Titan_MenuTitle(menu, "TF2 Loadouts -> Random slots\nAnother item at every spawn%s", Titan_IsMvM() ? "\nWeapons stay once a wave begins" : "");
	int count = Fetch_RandomCount(client);
	for (int i = 0; i < count; i++)
	{
		Tf2Random slot;
		Fetch_GetRandom(client, i, slot);
		if (slot.classType != classType)
		{
			continue;
		}
		char name[24], what[64], text[128], row[80];
		Tf2Item item;
		Slots_Name(slot.slot, slot.place, name, sizeof(name));
		if (Worn_Picked(client, slot, item))
		{
			Worn_ItemName(item, what, sizeof(what));
			FormatEx(text, sizeof(text), "%s (%d): %s", name, slot.count, what);
		}
		else
		{
			FormatEx(text, sizeof(text), "%s (%d): none now", name, slot.count);
		}
		TitanMenu_Fit(row, sizeof(row), text);
		menu.AddItem("", row, ITEMDRAW_DISABLED);
	}
	menu.AddItem(TF2L_MENU_MAKE, "Change them on titan.tf");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_OnRandom(Menu menu, MenuAction action, int client, int item)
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
		Menu_OpenPage(client);
	}
	return 0;
}
