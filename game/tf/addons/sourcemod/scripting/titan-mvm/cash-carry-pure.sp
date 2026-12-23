// titan-mvm: the rules of a Cash Pack that carries over (#1539), without the game: who has how much of
// it, and when it is used up, waits or is given. Included by titan-mvm.sp and by
// tests/test-titan-mvm-carry.sp on its own. Needs <sourcemod>.
//
//   used      given in a setup whose wave has not started: it is in the player's cash
//   waiting   the mission changed before that wave started: the player's next mission gives it
//
// Each change moves the whole amount, so a pack is in one place at a time and is never paid twice.

#define CARRY_NAME 64
#define CARRY_MOST 2000000000 // a sum stops here (32 bits)

enum struct CarryEntry
{
	int account;
	int used;
	int waiting;
	/** GetGameTickCount() of the last use: a lower tick later means the map loaded again. */
	int tick;
	char map[CARRY_NAME];
	char mission[CARRY_NAME];
}

static int Carry_Sum(int a, int b)
{
	return a > CARRY_MOST - b ? CARRY_MOST : a + b;
}

int Carry_Find(ArrayList list, int account)
{
	return list.FindValue(account, CarryEntry::account);
}

/** What waits for this account, 0 for nothing. */
int Carry_Waiting(ArrayList list, int account)
{
	int at = Carry_Find(list, account);
	return at == -1 ? 0 : list.Get(at, CarryEntry::waiting);
}

/** What this account was given in the setup that runs. */
stock int Carry_Used(ArrayList list, int account)
{
	int at = Carry_Find(list, account);
	return at == -1 ? 0 : list.Get(at, CarryEntry::used);
}

/** Whether anyone has a pack in use. */
bool Carry_InUse(ArrayList list)
{
	for (int i = 0; i < list.Length; i++)
	{
		if (list.Get(i, CarryEntry::used) > 0)
		{
			return true;
		}
	}
	return false;
}

/** A pack was given in setup. Several (a carried one and a new one) add up. */
void Carry_Use(ArrayList list, int account, int amount, const char[] map, const char[] mission, int tick)
{
	if (amount <= 0)
	{
		return;
	}
	CarryEntry entry;
	int at = Carry_Find(list, account);
	if (at == -1)
	{
		entry.account = account;
		at = list.PushArray(entry);
	}
	list.GetArray(at, entry);
	entry.used = Carry_Sum(entry.used, amount);
	entry.tick = tick;
	strcopy(entry.map, CARRY_NAME, map);
	strcopy(entry.mission, CARRY_NAME, mission);
	list.SetArray(at, entry);
}

/** The wave started: what was given in its setup is used up. True when something changed. */
bool Carry_WaveStarted(ArrayList list)
{
	bool changed = false;
	CarryEntry entry;
	for (int i = list.Length - 1; i >= 0; i--)
	{
		list.GetArray(i, entry);
		if (entry.used == 0)
		{
			continue;
		}
		changed = true;
		entry.used = 0;
		if (entry.waiting == 0)
		{
			list.Erase(i);
			continue;
		}
		list.SetArray(i, entry);
	}
	return changed;
}

/** The mission changed or restarted, which wiped all cash: what was in it waits. True when something changed. */
bool Carry_MissionChanged(ArrayList list)
{
	bool changed = false;
	CarryEntry entry;
	for (int i = 0; i < list.Length; i++)
	{
		list.GetArray(i, entry);
		changed = Carry_Lose(entry) || changed;
		list.SetArray(i, entry);
	}
	return changed;
}

static bool Carry_Lose(CarryEntry entry)
{
	if (entry.used == 0)
	{
		return false;
	}
	entry.waiting = Carry_Sum(entry.waiting, entry.used);
	entry.used = 0;
	return true;
}

/**
 * A map start as the plugin sees it: also right after it was loaded again in the middle of a map, and
 * then the cash is still there. On another map, on another mission, or on a map that has run for less
 * time than at the use, it is gone. `mission` is "" while the map has none yet.
 */
bool Carry_MapStarted(ArrayList list, const char[] map, const char[] mission, int tick)
{
	bool changed = false;
	CarryEntry entry;
	for (int i = 0; i < list.Length; i++)
	{
		list.GetArray(i, entry);
		if (StrEqual(entry.map, map, false) && tick >= entry.tick
			&& (mission[0] == '\0' || StrEqual(entry.mission, mission, false)))
		{
			continue;
		}
		changed = Carry_Lose(entry) || changed;
		list.SetArray(i, entry);
	}
	return changed;
}

/** Takes what waits for this account, to give it now. Returns it, with the mission it was used in. */
int Carry_Take(ArrayList list, int account, char[] mission, int maxlen)
{
	mission[0] = '\0';
	int at = Carry_Find(list, account);
	if (at == -1)
	{
		return 0;
	}
	CarryEntry entry;
	list.GetArray(at, entry);
	int amount = entry.waiting;
	strcopy(mission, maxlen, entry.mission);
	entry.waiting = 0;
	if (entry.used == 0)
	{
		list.Erase(at);
	}
	else
	{
		list.SetArray(at, entry);
	}
	return amount;
}

/** Whether `amount` fits in full on top of `cash`, under `limit`. */
bool Carry_Fits(int cash, int amount, int limit)
{
	return amount <= limit && cash <= limit - amount;
}

/** The list as KeyValues text, for the file. */
void Carry_ToFile(ArrayList list, const char[] path)
{
	KeyValues kv = new KeyValues("carry");
	CarryEntry entry;
	char key[16];
	for (int i = 0; i < list.Length; i++)
	{
		list.GetArray(i, entry);
		IntToString(entry.account, key, sizeof(key));
		kv.JumpToKey(key, true);
		kv.SetNum("used", entry.used);
		kv.SetNum("waiting", entry.waiting);
		kv.SetNum("tick", entry.tick);
		kv.SetString("map", entry.map);
		kv.SetString("mission", entry.mission);
		kv.GoBack();
	}
	kv.Rewind();
	kv.ExportToFile(path);
	delete kv;
}

/** Fills the list from a file of Carry_ToFile. False when there is none. */
bool Carry_FromFile(ArrayList list, const char[] path)
{
	list.Clear();
	KeyValues kv = new KeyValues("carry");
	bool read = FileExists(path) && kv.ImportFromFile(path);
	if (read && kv.GotoFirstSubKey())
	{
		do
		{
			CarryEntry entry;
			char key[16];
			kv.GetSectionName(key, sizeof(key));
			entry.account = StringToInt(key);
			entry.used = kv.GetNum("used");
			entry.waiting = kv.GetNum("waiting");
			entry.tick = kv.GetNum("tick");
			kv.GetString("map", entry.map, CARRY_NAME);
			kv.GetString("mission", entry.mission, CARRY_NAME);
			if (entry.account != 0 && entry.used >= 0 && entry.waiting >= 0 && entry.used + entry.waiting != 0)
			{
				list.PushArray(entry);
			}
		}
		while (kv.GotoNextKey());
	}
	delete kv;
	return read;
}
