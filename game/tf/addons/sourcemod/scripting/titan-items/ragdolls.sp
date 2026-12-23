// titan-items: equipping a Death Ragdoll (titantf/titan#1485). One item fits
// two slots: your own body when you die, and the bodies of the players you
// kill. Equip asks which, or both; `!ragdoll` opens the loadout page that has
// them. titan-cosmetics (ragdolls.sp) shows the look.

#define RAGDOLL_ITEM_TYPE "Death Ragdoll"
#define RAGDOLL_OWN_SLOT "ragdoll"
#define RAGDOLL_KILLS_SLOT "killragdoll"

/** `!ragdoll`: the loadout page with both slots. */
void Ragdolls_Menu(int client)
{
	char key[SLOT_KEY_LEN], label[64], filter[ITEM_TYPE_LEN];
	for (int row = 0; row < Slots_MenuCount(); row++)
	{
		if (Slots_MenuRow(row, key, sizeof(key), label, sizeof(label), filter, sizeof(filter)) && StrEqual(key, RAGDOLL_OWN_SLOT))
		{
			g_Menu[client].loadoutPage = row / LOADOUT_ROWS_PER_PAGE;
			break;
		}
	}
	Loadout_Menu(client);
}

bool Ragdolls_Selected(int client)
{
	return StrContains(g_Selected[client].type, RAGDOLL_ITEM_TYPE) != -1;
}

/** The slot holds the item of the inspect panel, picked by the player. */
static bool Ragdolls_Holds(int client, const char[] slot)
{
	SlotContent content;
	Slots_Read(client, slot, content);
	return !content.random && content.itemRef[0] != '\0' && StrEqual(content.itemRef, g_Selected[client].itemRef);
}

/**
 * Whether the panel offers Unequip: only when it was opened for a slot that
 * holds the item. From the backpack Equip lists both slots, also to take it off.
 */
bool Ragdolls_InSlot(int client)
{
	return g_Menu[client].region[0] != '\0' && Ragdolls_Holds(client, g_Menu[client].region);
}

/** Equip from the backpack: when you die, when you kill, or both. */
void Ragdolls_EquipMenu(int client)
{
	char text[192], info[SLOT_KEY_LEN + ITEM_ID_LEN];
	Format(text, sizeof(text), "Show %s when?", g_Selected[client].name);
	Titan_RemoveHexColors(text, sizeof(text));
	Menu menu = new Menu(Ragdolls_EquipHandler, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, text);
	Ragdolls_AddSlot(client, menu, RAGDOLL_OWN_SLOT, "When you die");
	Ragdolls_AddSlot(client, menu, RAGDOLL_KILLS_SLOT, "When you kill");
	// The item travels with the row: a panel opened since must not be equipped.
	FormatEx(info, sizeof(info), "both|%s", g_Selected[client].inventoryId);
	menu.AddItem(info, "Both");
	if (Ragdolls_Holds(client, RAGDOLL_OWN_SLOT) || Ragdolls_Holds(client, RAGDOLL_KILLS_SLOT))
	{
		FormatEx(info, sizeof(info), "none|%s", g_Selected[client].inventoryId);
		menu.AddItem(info, "Unequip");
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

/** One slot and what it holds now. */
static void Ragdolls_AddSlot(int client, Menu menu, const char[] slot, const char[] label)
{
	char text[ITEM_NAME_LEN + 32], info[SLOT_KEY_LEN + ITEM_ID_LEN];
	char holds[ITEM_NAME_LEN];
	Actions_SlotHolds(client, slot, "(empty)", holds, sizeof(holds));
	FormatEx(text, sizeof(text), "%s: %s", label, holds);
	FormatEx(info, sizeof(info), "%s|%s", slot, g_Selected[client].inventoryId);
	menu.AddItem(info, text);
}

public int Ragdolls_EquipHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack && Items_IsHuman(client))
	{
		Inspect_Panel(client);
	}
	else if (action == MenuAction_Select && Items_IsHuman(client))
	{
		char info[SLOT_KEY_LEN + ITEM_ID_LEN], slot[SLOT_KEY_LEN];
		menu.GetItem(item, info, sizeof(info));
		int bar = SplitString(info, "|", slot, sizeof(slot));
		if (bar == -1 || !StrEqual(info[bar], g_Selected[client].inventoryId))
		{
			PrintToChat(client, "%s That item is no longer selected: open it again to equip it.", CHAT_TAG);
		}
		else if (StrEqual(slot, "both"))
		{
			// Two slots, two events; only the second one shows its confirmation.
			if (Actions_Equip(client, RAGDOLL_OWN_SLOT, false))
			{
				Actions_Equip(client, RAGDOLL_KILLS_SLOT);
			}
		}
		else if (StrEqual(slot, "none"))
		{
			bool own = Ragdolls_Holds(client, RAGDOLL_OWN_SLOT);
			bool kills = Ragdolls_Holds(client, RAGDOLL_KILLS_SLOT);
			if (own && !Actions_Unequip(client, RAGDOLL_OWN_SLOT, !kills))
			{
				return 0;
			}
			if (kills)
			{
				Actions_Unequip(client, RAGDOLL_KILLS_SLOT);
			}
		}
		else
		{
			Actions_Equip(client, slot);
		}
	}
	return 0;
}
