// titan-mvm, the extended upgrade station (titantf/titan#1640): its lists, and what works for a player.
// Used by upgrade-extended.sp, which has the explanation.

/* ------------------------------ the lists --------------------------------- */

/**
 * The pool and its lists: TF2's own (0), the nine class files (1 to 9), and for each class what !upgrades adds
 * (10 to 18). The last nine have no file and nobody's station has them.
 */
bool UpExt_Read(char[] why, int size)
{
	g_iUpStart = UpPure_AddList(g_hUpAll, AUTO_STOCK_LIST);
	if (!UpLists_ReadFile(AUTO_STOCK_LIST, g_iUpStart))
	{
		FormatEx(why, size, "%s cannot be read", AUTO_STOCK_LIST);
		return false;
	}
	g_iUpExtStock = g_hUpPool.Length;
	char path[PLATFORM_MAX_PATH];
	for (int class = 1; class <= UPEXT_CLASSES; class++)
	{
		UpExt_ClassFile(class, path, sizeof(path));
		UpPure_AddList(g_hUpAll, path);
	}
	for (int class = 1; class <= UPEXT_CLASSES; class++)
	{
		UpPure_PushList(g_hUpAll, "", UPKIND_MENU + class);
	}
	if (!UpExt_ReadAll(why, size))
	{
		return false;
	}
	int all = g_hUpPool.Length;
	for (int class = 1; class <= UPEXT_CLASSES; class++)
	{
		UpExt_ClassFile(class, path, sizeof(path));
		if (!UpLists_ReadFile(path, class) || g_hUpPool.Length != all)
		{
			FormatEx(why, size, "%s is missing or not up to date (bun run game:upgrades)", path);
			return false;
		}
	}
	return true;
}

/** extended.txt: TF2's own upgrades have to be the same ones at the same places, the others go into the pool. */
static bool UpExt_ReadAll(char[] why, int size)
{
	g_hUpExtNeeds.Clear();
	KeyValues kv = new KeyValues("upgrades");
	if (!kv.ImportFromFile(UPEXT_FILE) || !kv.JumpToKey("ItemUpgrades") || !kv.GotoFirstSubKey())
	{
		delete kv;
		FormatEx(why, size, "%s cannot be read", UPEXT_FILE);
		return false;
	}
	UpEntry entry;
	char classes[96], needs[UPEXT_NEEDS_LEN];
	bool good = true;
	int place = 0;
	do
	{
		good = UpLists_ReadEntry(kv, AUTO_GROUP_ITEM, entry) && UpPure_Find(g_hUpPool, entry) == (place < g_iUpExtStock ? place : -1);
		if (!good)
		{
			FormatEx(why, size, "upgrade %d of %s is not as in TF2, or is there twice", place + 1, UPEXT_FILE);
			break;
		}
		kv.GetString("needs", needs, sizeof(needs));
		g_hUpExtNeeds.PushString(needs);
		if (place >= g_iUpExtStock)
		{
			entry.lists = 0;
			g_hUpPool.PushArray(entry, sizeof(entry));
			kv.GetString("classes", classes, sizeof(classes));
			for (int class = 1; class <= UPEXT_CLASSES; class++)
			{
				if (UpExtPure_Names(classes, g_AutoClassNames[class]))
				{
					UpPure_PutIn(g_hUpPool, g_hUpAll, UPEXT_CLASSES + class, place);
				}
			}
		}
		place++;
	}
	while (kv.GotoNextKey());
	delete kv;
	if (good && (place <= g_iUpExtStock || place > UPLISTS_POOL_MOST))
	{
		good = false;
		FormatEx(why, size, "%s has %d upgrades, TF2 has %d", UPEXT_FILE, place, g_iUpExtStock);
	}
	return good;
}

/** As UpLists_Prove, but nothing may be left out: `needs` and TF2's own places count on it. */
bool UpExt_Prove(char[] why, int size)
{
	int all = g_hUpPool.Length;
	if (!UpLists_Prove(why, size))
	{
		return false;
	}
	if (g_hUpPool.Length == all)
	{
		return true;
	}
	FormatEx(why, size, "TF2 does not know %d of the upgrades in %s", all - g_hUpPool.Length, UPEXT_FILE);
	UpLists_LoadFile(AUTO_STOCK_LIST);
	return false;
}

/* ------------------------------ what works for a player ------------------ */

/** What !upgrades shows, one bit for each list. */
int UpExt_MenuView(int class)
{
	return 1 << g_iUpStart | 1 << class | 1 << (UPEXT_CLASSES + class);
}

/** What a player carries, as UpExtPure_Carries reads it. */
void UpExt_Carried(int client, char[] out, int size)
{
	strcopy(out, size, ",");
	for (int i = 0; i < GetEntPropArraySize(client, Prop_Send, "m_hMyWeapons"); i++)
	{
		int weapon = GetEntPropEnt(client, Prop_Send, "m_hMyWeapons", i);
		if (weapon != -1)
		{
			UpExt_AddCarried(weapon, out, size);
		}
	}
	static const char worn[][] = { "tf_wearable*", "tf_powerup_bottle" };
	for (int i = 0; i < sizeof(worn); i++)
	{
		int entity = -1;
		while ((entity = FindEntityByClassname(entity, worn[i])) != -1)
		{
			if (GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") == client)
			{
				UpExt_AddCarried(entity, out, size);
			}
		}
	}
}

static void UpExt_AddCarried(int entity, char[] out, int size)
{
	char name[64];
	GetEntityClassname(entity, name, sizeof(name));
	if (!StrEqual(name, "tf_wearable")) // a hat
	{
		Format(out, size, "%s%s:%d,", out, name, GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex"));
	}
}

/** True when an upgrade does something for this player on this slot. TF2 checks its own upgrades itself. */
bool UpExt_Fits(int client, int place, int slot, const char[] carried)
{
	if (!g_bUpExt || place < g_iUpExtStock || place >= g_hUpPool.Length)
	{
		return true;
	}
	UpEntry entry;
	g_hUpPool.GetArray(place, entry, sizeof(entry));
	if (!(entry.lists & UpExt_MenuView(view_as<int>(TF2_GetPlayerClass(client)))))
	{
		return false; // another class's
	}
	if (entry.group == AUTO_GROUP_ITEM)
	{
		char weapon[64];
		int entity = slot > 2 ? -1 : AutoUpgrade_WeaponIn(client, slot);
		if (entity != -1)
		{
			GetEntityClassname(entity, weapon, sizeof(weapon));
		}
		return UpExtPure_Works(entry.attr, slot, weapon);
	}
	char needs[UPEXT_NEEDS_LEN];
	g_hUpExtNeeds.GetString(place, needs, sizeof(needs));
	return UpExtPure_Carries(needs, carried);
}

/** The same for one buy. */
bool UpExt_FitsNow(int client, int place, int slot)
{
	char carried[1024];
	UpExt_Carried(client, carried, sizeof(carried));
	return UpExt_Fits(client, place, slot, carried);
}
