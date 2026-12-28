// titan-mvm: the upgrades the menu shows (upgrade-menu.sp), read from the station's file or from the lists of
// upgrade-lists.sp (#1675).

enum struct UpgradeEntry
{
	char attr[UPGRADE_MENU_ATTR_LEN];
	float increment;
	int cost;
	int group;
	int lists;   // the lists that have it, one bit each (upgrade-lists.sp)
}

ArrayList g_hUpgrades;   // UpgradeEntry
int g_iUpgradesGen;      // goes up whenever g_hUpgrades is read again

/** Every upgrade of the map's lists, in the order of the combined one. */
void UpgradeMenu_ReadPool()
{
	UpgradeEntry entry;
	g_hUpgrades.Clear();
	g_iUpgradesGen++;
	for (int i = 0; i < UpLists_Count(); i++)
	{
		UpLists_Entry(i, entry.attr, sizeof(entry.attr), entry.increment, entry.cost, entry.group, entry.lists);
		g_hUpgrades.PushArray(entry);
	}
}

/** What TF2 asks this player for it, which can be half the list's price (autoupgrade-lists.sp). */
int UpgradeMenu_Price(int client, UpgradeEntry entry, int slot)
{
	return AutoLists_Price(entry.attr, entry.cost, slot, view_as<int>(TF2_GetPlayerClass(client)));
}

/** As TF2 reads a block: an entry without all five keys ends the block. */
void UpgradeMenu_ParseBlock(KeyValues kv, const char[] block, int group)
{
	if (!kv.JumpToKey(block))
	{
		return;
	}
	if (kv.GotoFirstSubKey())
	{
		static const char required[][] = { "attribute", "icon", "increment", "cap", "cost" };
		do
		{
			for (int i = 0; i < sizeof(required); i++)
			{
				if (kv.GetDataType(required[i]) == KvData_None)
				{
					kv.GoBack();
					kv.GoBack();
					return;
				}
			}
			UpgradeEntry entry;
			kv.GetString("attribute", entry.attr, sizeof(entry.attr));
			TrimString(entry.attr);
			entry.increment = kv.GetFloat("increment");
			entry.cost = kv.GetNum("cost");
			entry.group = kv.GetNum("ui_group", group);
			entry.lists = -1;
			g_hUpgrades.PushArray(entry);
		}
		while (kv.GotoNextKey());
		kv.GoBack();
	}
	kv.GoBack();
}

/**
 * "+0.25", "+5", trailing zeros dropped. A step below 0 (reload time, damage taken) shows as "+" too: the
 * names say what gets better ("reload speed", "bullet resistance"). A step of 0 is a
 * canteen charge that lets nothing through: "full".
 */
void UpgradeMenu_FormatStep(float value, char[] text, int size)
{
	if (value == 0.0)
	{
		strcopy(text, size, "full");
		return;
	}
	FormatEx(text, size, "+%.3f", FloatAbs(value));
	int len = strlen(text);
	while (len > 2 && text[len - 1] == '0')
	{
		text[--len] = '\0';
	}
	if (text[len - 1] == '.')
	{
		text[len - 1] = '\0';
	}
}
