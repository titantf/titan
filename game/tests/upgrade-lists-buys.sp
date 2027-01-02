// The buys of upgrade-lists-test.sp (titantf/titan#1675): the way of a real station click, checked by cash and attribute.

/* ------------------------------ buying ------------------------------------ */

int Cash(int bot)
{
	return GetEntProp(bot, Prop_Send, "m_nCurrency");
}

void SetCash(int bot, int cash)
{
	SetEntProp(bot, Prop_Send, "m_nCurrency", cash);
}

void Station(int bot, bool open)
{
	if (open)
	{
		SetEntProp(bot, Prop_Send, "m_bInUpgradeZone", 1);
	}
	KeyValues kv = new KeyValues(open ? "MvM_UpgradesBegin" : "MvM_UpgradesDone");
	FakeClientCommandKeyValues(bot, kv);
	delete kv;
	if (!open)
	{
		SetEntProp(bot, Prop_Send, "m_bInUpgradeZone", 0);
	}
}

void Order(int bot, int slot, int place, int count)
{
	KeyValues kv = new KeyValues("MVM_Upgrade");
	kv.JumpToKey("upgrade", true);
	kv.SetNum("itemslot", slot);
	kv.SetNum("upgrade", place);
	kv.SetNum("count", count);
	kv.Rewind();
	FakeClientCommandKeyValues(bot, kv);
	delete kv;
}

/** The value on the weapon, or on the player for slot -1. NO_ATTR when it is not there. */
float Attribute(int bot, int slot, const char[] attr)
{
	int on = slot == -1 ? bot : GetPlayerWeaponSlot(bot, slot);
	if (on == -1)
	{
		return NO_ATTR;
	}
	char code[256];
	FormatEx(code, sizeof(code), "EntIndexToHScript(%d).KeyValueFromFloat(\"speed\", self.%s(\"%s\", %.1f))", g_iOut,
		slot == -1 ? "GetCustomAttribute" : "GetAttribute", attr, NO_ATTR);
	SetEntPropFloat(g_iOut, Prop_Data, "m_flSpeed", 0.0);
	SetVariantString(code);
	AcceptEntityInput(on, "RunScriptCode");
	return GetEntPropFloat(g_iOut, Prop_Data, "m_flSpeed");
}

/** The map's own file for a list, from the outputs of its entities. */
bool FindList(const char[] part, char[] path, int size)
{
	char value[1024], name[64];
	if (strncmp(part, "extended", 8) == 0)
	{
		FormatEx(path, size, "scripts/titan_upgrades/%s.txt", part); // ours: the map does not name it
		return true;
	}
	for (int i = 0; i < EntityLump.Length(); i++)
	{
		EntityLumpEntry entry = EntityLump.Get(i);
		for (int k = 0; k < entry.Length; k++)
		{
			entry.Get(k, _, _, value, sizeof(value));
			int at = StrContains(value, "SetCustomUpgradesFile", false);
			if (at == -1)
			{
				continue;
			}
			strcopy(path, size, value[at + 22]);
			for (int c = 0; path[c] != '\0'; c++)
			{
				if (path[c] == ',' || path[c] == '\x1B')
				{
					path[c] = '\0';
					break;
				}
			}
			strcopy(name, sizeof(name), path[FindCharInString(path, '/', true) + 1]);
			ReplaceString(name, sizeof(name), ".txt", "");
			ReplaceString(name, sizeof(name), "_new", "");
			if (StrEqual(name, part, false))
			{
				delete entry;
				return true;
			}
		}
		delete entry;
	}
	return false;
}

ArrayList ReadList(const char[] part)
{
	char path[PLATFORM_MAX_PATH];
	KeyValues kv = new KeyValues("upgrades");
	if (!FindList(part, path, sizeof(path)) || !kv.ImportFromFile(path))
	{
		Check(false, "the list %s cannot be read (%s)", part, path);
		delete kv;
		return null;
	}
	ArrayList list = new ArrayList(sizeof(Entry));
	Entry entry;
	for (int block = 0; block < 2; block++)
	{
		kv.Rewind();
		if (!kv.JumpToKey(block == 0 ? "ItemUpgrades" : "PlayerUpgrades") || !kv.GotoFirstSubKey())
		{
			continue;
		}
		do
		{
			kv.GetString("attribute", entry.attr, sizeof(entry.attr));
			entry.cost = kv.GetNum("cost");
			entry.group = kv.GetNum("ui_group", block);
			list.PushArray(entry, sizeof(entry));
		}
		while (kv.GotoNextKey());
	}
	delete kv;
	LogMessage("UPTEST read %d upgrades from %s", list.Length, path);
	return list;
}

/** Orders every place of the list once for each slot. TF2 refuses what does not fit the weapon; the rest has to be right. */
void BuyList(int bot, const char[] part)
{
	ArrayList list = ReadList(part);
	if (list == null || !Here(bot))
	{
		Check(false, "%N cannot buy from %s", bot, part);
		delete list;
		return;
	}
	Clear(bot);
	int bought = 0, wrong = 0, extra = 0;
	Entry entry;
	Station(bot, true);
	for (int place = 0; place < list.Length; place++)
	{
		list.GetArray(place, entry, sizeof(entry));
		for (int slot = entry.group == 1 ? -1 : 0; slot < (entry.group == 1 ? 0 : 3) && entry.group < 2; slot++)
		{
			SetCash(bot, CASH);
			float before = Attribute(bot, slot, entry.attr);
			Order(bot, slot, place, 1);
			int paid = CASH - Cash(bot);
			if (paid == 0)
			{
				continue;
			}
			float after = Attribute(bot, slot, entry.attr);
			bought++;
			extra += place >= STOCK ? 1 : 0;
			// TF2 asks half for some upgrades on a weapon that is not the class's main one.
			if ((paid != entry.cost && paid != entry.cost / 2) || view_as<int>(before) == view_as<int>(after))
			{
				wrong++;
				LogMessage("UPTEST wrong: %N place %d \"%s\" slot %d paid %d of %d, value %f then %f", bot, place, entry.attr, slot, paid, entry.cost, before, after);
			}
		}
	}
	Station(bot, false);
	Check(!g_bExt || extra >= 3, "%N bought %d extended upgrades at the station", bot, extra);
	Check(bought >= 5 && wrong == 0, "%N bought %d times from %s (%d places), %d wrong in price or attribute", bot, bought, part, list.Length, wrong);
	delete list;
}

/**
 * !upgrades: the test build of titan-mvm buys a bot one of everything the menu shows, and logs what TF2 took. Here:
 * the attributes are on the weapons and the player.
 */
void BuyShown(int bot, const char[] class)
{
	KeyValues kv = new KeyValues("upgrades");
	if (!Here(bot) || !kv.ImportFromFile("scripts/titan_upgrades/extended.txt") || !kv.JumpToKey("ItemUpgrades") || !kv.GotoFirstSubKey())
	{
		Check(false, "%N cannot buy from !upgrades", bot);
		delete kv;
		return;
	}
	Clear(bot);
	SetEntProp(bot, Prop_Send, "m_bInUpgradeZone", 1);
	FakeClientCommand(bot, "sm_upgrades");
	SetEntProp(bot, Prop_Send, "m_bInUpgradeZone", 0);
	char attr[64], classes[96];
	int has = 0, of = 0;
	do
	{
		kv.GetString("classes", classes, sizeof(classes));
		if (!StrEqual(classes, "all") && StrContains(classes, class) == -1)
		{
			continue;
		}
		kv.GetString("attribute", attr, sizeof(attr));
		bool found = false;
		for (int slot = -1; slot < 3 && !found; slot++)
		{
			found = Attribute(bot, slot, attr) != NO_ATTR;
		}
		of++;
		has += found ? 1 : 0;
		if (!found)
		{
			LogMessage("UPTEST %N has no \"%s\" from !upgrades", bot, attr);
		}
	}
	while (kv.GotoNextKey());
	delete kv;
	Check(has >= 20, "%N has %d of the %d extended upgrades for a %s from !upgrades", bot, has, of, class);
	Clear(bot);
}

/** One buy and its sale in the same visit. */
void Sell(int bot, const char[] part, int from = 0)
{
	ArrayList list = ReadList(part);
	if (list == null)
	{
		return;
	}
	Clear(bot);
	Entry entry;
	Station(bot, true);
	for (int place = from; place < list.Length; place++)
	{
		list.GetArray(place, entry, sizeof(entry));
		int slot = entry.group == 1 ? -1 : 0;
		SetCash(bot, CASH);
		float before = Attribute(bot, slot, entry.attr);
		Order(bot, slot, place, 1);
		int paid = CASH - Cash(bot);
		if (paid == 0 || entry.group > 1)
		{
			continue;
		}
		float bought = Attribute(bot, slot, entry.attr);
		Order(bot, slot, place, -1);
		float after = Attribute(bot, slot, entry.attr);
		Check(Cash(bot) == CASH && bought != after, "%N sold place %d \"%s\" again: paid %d, cash after %d, value %f, %f, %f", bot, place, entry.attr, paid, Cash(bot), before, bought, after);
		break;
	}
	Station(bot, false);
	delete list;
}

void Clear(int bot)
{
	SetVariantString("self.GrantOrRemoveAllUpgrades(true, true)");
	AcceptEntityInput(bot, "RunScriptCode");
}

/** How long TF2 needs for a full refund, with upgrades and once more with none. */
void Refund(int bot, const char[] name)
{
	float took[2];
	int back[2];
	Profiler clock = new Profiler();
	for (int i = 0; i < 2; i++)
	{
		SetCash(bot, 0);
		SetVariantString("self.GrantOrRemoveAllUpgrades(true, true)");
		clock.Start();
		AcceptEntityInput(bot, "RunScriptCode");
		clock.Stop();
		took[i] = clock.Time * 1000.0;
		back[i] = Cash(bot);
	}
	delete clock;
	LogMessage("UPTEST refund %s %s: %.2f ms for %d cash back, %.2f ms with nothing left (%d)", g_sMode, name, took[0], back[0], took[1], back[1]);
	Check(took[0] < 50.0, "a full refund of the %s takes %.2f ms, under 50", name, took[0]);
}

/** Nothing is left of what they had. Their own weapons have no attributes. */
void Gone(int bot)
{
	ArrayList list = ReadList(g_bExt ? "extended" : "mvm_pu");
	if (list == null || !Here(bot))
	{
		Check(false, "%N cannot be looked at after a refund", bot);
		delete list;
		return;
	}
	int left = 0;
	Entry entry;
	for (int place = 0; place < list.Length; place++)
	{
		list.GetArray(place, entry, sizeof(entry));
		for (int slot = -1; slot < 3 && entry.group < 2; slot++)
		{
			float value = Attribute(bot, slot, entry.attr);
			if (value != NO_ATTR)
			{
				left++;
				LogMessage("UPTEST wrong: %N still has \"%s\" on slot %d after a refund: %f", bot, entry.attr, slot, value);
			}
		}
	}
	Check(left == 0, "%N has %d upgrades left after a full refund", bot, left);
	delete list;
}

/* ------------------------------ what stays -------------------------------- */

char g_sKept[MAXPLAYERS + 1][64];
int g_iKeptSlot[MAXPLAYERS + 1];
float g_flKept[MAXPLAYERS + 1];

/** One upgrade for the primary weapon, to look for later. */
void BuyOne(int bot, const char[] part, int from = 0, bool clear = true)
{
	g_sKept[bot][0] = '\0';
	ArrayList list = ReadList(part);
	if (list == null || !Here(bot))
	{
		delete list;
		return;
	}
	if (clear)
	{
		Clear(bot);
	}
	Entry entry;
	Station(bot, true);
	for (int place = from; place < list.Length && g_sKept[bot][0] == '\0'; place++)
	{
		list.GetArray(place, entry, sizeof(entry));
		if (entry.group != 0)
		{
			continue;
		}
		SetCash(bot, CASH);
		Order(bot, 0, place, 1);
		if (Cash(bot) != CASH)
		{
			strcopy(g_sKept[bot], sizeof(g_sKept[]), entry.attr);
			g_iKeptSlot[bot] = 0;
			g_flKept[bot] = Attribute(bot, 0, entry.attr);
		}
	}
	Station(bot, false);
	delete list;
}

void StillHas(int bot, const char[] after)
{
	if (g_sKept[bot][0] == '\0' || !Here(bot))
	{
		Check(false, "%N has nothing to look for after %s", bot, after);
		return;
	}
	float now = Attribute(bot, g_iKeptSlot[bot], g_sKept[bot]);
	Check(g_flKept[bot] != NO_ATTR && FloatAbs(now - g_flKept[bot]) < 0.001, "%N still has \"%s\" after %s: %f, bought %f", bot, g_sKept[bot], after, now, g_flKept[bot]);
}

/** The robots win the round. */
void LoseWave()
{
	int win = CreateEntityByName("game_round_win");
	if (win == -1)
	{
		return;
	}
	DispatchKeyValue(win, "TeamNum", "3");
	DispatchKeyValue(win, "force_map_reset", "1");
	DispatchSpawn(win);
	AcceptEntityInput(win, "RoundWin");
}
