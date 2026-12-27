// titan-consumables: the panel of !c, the 8 consumable slots (slots.sp).
// Keys 1 to 8 are the slots, 0 is Exit. With nothing equipped the loadout
// opens instead (#2029).

void SlotsMenu_Show(int client)
{
	Panel panel = TitanMenu_Page("Consumables");
	char line[160], suffix[16], row[49]; // eight rows of 48 bytes fit in the 511 bytes of a panel
	bool alive = IsPlayerAlive(client);
	int equipped = 0;
	for (int i = 0; i < CONS_SLOTS; i++)
	{
		if (g_sSlotRef[client][i][0] == '\0')
		{
			panel.DrawItem("Empty", ITEMDRAW_DISABLED);
			continue;
		}
		equipped++;
		Format(line, sizeof(line), "%s %s", g_sSlotQuality[client][i], g_sSlotName[client][i]);
		Titan_RemoveHexColors(line, sizeof(line));
		int failChance = FailChance_Of(client, g_sSlotRef[client][i]);
		suffix[0] = '\0';
		if (failChance > 0)
		{
			Format(suffix, sizeof(suffix), " (%d%% fail)", failChance);
		}
		TitanMenu_Fit(row, sizeof(row) - strlen(suffix), line, TITAN_MENU_WIDTH - strlen(suffix));
		StrCat(row, sizeof(row), suffix);
		panel.DrawItem(row, alive || Slots_WorksDead(g_sSlotFunction[client][i]) ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	}
	if (equipped > 0)
	{
		TitanMenu_PageEnd(panel, false, false);
		panel.Send(client, SlotsMenu_Handler, 5);
	}
	else
	{
		Titan_PrintToChat(client, "You have no consumable equipped. Pick one in your loadout. Guide: titan.tf/docs/economy/inventory#consumables");
		FakeClientCommandEx(client, "sm_loadout");
	}
	delete panel;
}

public int SlotsMenu_Handler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select && param >= 1 && param <= CONS_SLOTS)
	{
		Slots_Use(client, param);
	}
	return 0;
}
