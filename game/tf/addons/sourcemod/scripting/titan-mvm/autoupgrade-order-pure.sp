// titan-mvm auto-upgrade: the text form of a player's own upgrade order (titantf/titan#1327).
// Pure text rules, so tests/test-titan-mvm-autoupgrade.sp includes this file on its own. Needs <sourcemod>.
// The website has the same rules in packages/contracts/src/mvm-upgrade-order.ts: change both.
//
// The setting mvmUpgradeOrder has one entry per class with an order, with commas between them:
//   <class><groups><picks>      6WBC1a2b3c4d,1C
//   class    TF2's class number, 1 to 9
//   groups   W (weapons), B (body), C (canteen) in the order they are bought, or nothing
//   picks    up to 10 upgrades of 4 hex digits each (AutoOrder_Id), the first one is bought first
// A class without an entry has Titan's order. What does not read as an entry is left out.

#define AUTO_ORDER_LEN 481      // the setting takes 480 characters; nine full entries are 413
#define AUTO_ORDER_ENTRY 48
#define AUTO_ORDER_PICKS 10
#define AUTO_ORDER_GROUPS 3
#define AUTO_ORDER_RANKS 33     // three groups, each with its picks and then the rest

// In the order of AUTO_GROUP_ITEM, AUTO_GROUP_PLAYER and AUTO_GROUP_CANTEEN (autoupgrade-data.sp).
static const char s_OrderLetters[] = "WBC";

enum struct AutoOrder
{
	char groups[4];               // such as "BWC", "" when the player set no group order
	int picks[AUTO_ORDER_PICKS];  // AutoOrder_Id of each
	int count;
}

/** The number an upgrade has in the setting: slot name and attribute, in any letter case. */
int AutoOrder_Id(const char[] slot, const char[] attr)
{
	int id = AutoOrder_Hash(5381, slot);
	id = AutoOrder_Hash(id, " ");
	return AutoOrder_Hash(id, attr);
}

static int AutoOrder_Hash(int hash, const char[] text)
{
	for (int i = 0; text[i] != '\0'; i++)
	{
		hash = ((hash * 33) ^ CharToLower(text[i])) & 0xFFFF;
	}
	return hash;
}

/** 0 weapons, 1 body, 2 canteen; -1 for any other character. */
int AutoOrder_GroupIndex(int letter)
{
	for (int i = 0; i < AUTO_ORDER_GROUPS; i++)
	{
		if (letter == s_OrderLetters[i])
		{
			return i;
		}
	}
	return -1;
}

/** The entry of a class without its number. False, and "", when the class has none. */
bool AutoOrder_Entry(const char[] text, int class, char[] out, int size)
{
	out[0] = '\0';
	bool start = true;
	for (int i = 0; text[i] != '\0'; i++)
	{
		if (start && text[i] == '0' + class)
		{
			int len = 0;
			for (int k = i + 1; text[k] != '\0' && text[k] != ',' && len < size - 1; k++)
			{
				out[len++] = text[k];
			}
			out[len] = '\0';
			return len > 0;
		}
		start = text[i] == ',';
	}
	return false;
}

/** Reads an entry. False when it orders nothing. */
bool AutoOrder_Read(const char[] entry, AutoOrder order)
{
	order.groups[0] = '\0';
	order.count = 0;
	int seen = 0, pos = 0;
	for (int i = 0; i < AUTO_ORDER_GROUPS && entry[i] != '\0'; i++)
	{
		int group = AutoOrder_GroupIndex(entry[i]);
		if (group == -1)
		{
			break;
		}
		seen |= 1 << group;
	}
	if (seen == 7)
	{
		strcopy(order.groups, sizeof(order.groups), entry);
		pos = AUTO_ORDER_GROUPS;
	}
	int id;
	while (order.count < AUTO_ORDER_PICKS && (id = AutoOrder_Hex(entry[pos])) != -1)
	{
		pos += 4;
		if (AutoOrder_PickAt(order, id) == -1)
		{
			order.picks[order.count++] = id;
		}
	}
	return order.groups[0] != '\0' || order.count > 0;
}

/** Four hex digits, -1 when the text does not start with them. */
static int AutoOrder_Hex(const char[] text)
{
	int value = 0;
	for (int i = 0; i < 4; i++)
	{
		int c = CharToLower(text[i]);
		if (c >= '0' && c <= '9')
		{
			value = value * 16 + c - '0';
		}
		else if (c >= 'a' && c <= 'f')
		{
			value = value * 16 + c - 'a' + 10;
		}
		else
		{
			return -1;
		}
	}
	return value;
}

/** The entry of an order, "" when it orders nothing. */
void AutoOrder_Write(AutoOrder order, char[] out, int size)
{
	strcopy(out, size, order.groups);
	int len = strlen(out);
	for (int i = 0; i < order.count; i++)
	{
		len += FormatEx(out[len], size - len, "%04x", order.picks[i]);
	}
}

/** Puts a class's entry in the setting's text, or takes it out when it is "". */
void AutoOrder_Put(char[] text, int size, int class, const char[] entry)
{
	char old[AUTO_ORDER_LEN], part[AUTO_ORDER_ENTRY];
	strcopy(old, sizeof(old), text);
	text[0] = '\0';
	int len = 0;
	for (int i = 1; i <= 9; i++)
	{
		if (i == class)
		{
			strcopy(part, sizeof(part), entry);
		}
		else
		{
			AutoOrder_Entry(old, i, part, sizeof(part));
		}
		if (part[0] != '\0')
		{
			len += FormatEx(text[len], size - len, "%s%d%s", len > 0 ? "," : "", i, part);
		}
	}
}

/** Puts the entries of the classes in `classes` (bits, 1 << class) from `from` in the setting's text. The others stay. */
void AutoOrder_Merge(char[] text, int size, const char[] from, int classes)
{
	char entry[AUTO_ORDER_ENTRY];
	for (int class = 1; class <= 9; class++)
	{
		if ((classes & (1 << class)) != 0)
		{
			AutoOrder_Entry(from, class, entry, sizeof(entry));
			AutoOrder_Put(text, size, class, entry);
		}
	}
}

/** The place of an upgrade among the picks from 0, -1 when it is not picked. */
int AutoOrder_PickAt(AutoOrder order, int id)
{
	for (int i = 0; i < order.count; i++)
	{
		if (order.picks[i] == id)
		{
			return i;
		}
	}
	return -1;
}

/** Picks an upgrade as the next one, or takes the pick back. False when all picks are used. */
bool AutoOrder_Toggle(AutoOrder order, int id)
{
	int at = AutoOrder_PickAt(order, id);
	if (at == -1)
	{
		if (order.count >= AUTO_ORDER_PICKS)
		{
			return false;
		}
		order.picks[order.count++] = id;
		return true;
	}
	order.count--;
	for (int i = at; i < order.count; i++)
	{
		order.picks[i] = order.picks[i + 1];
	}
	return true;
}

/** Moves a group to the front; the other two keep their order. */
void AutoOrder_First(AutoOrder order, int group)
{
	char old[4];
	strcopy(old, sizeof(old), order.groups);
	if (old[0] == '\0')
	{
		strcopy(old, sizeof(old), s_OrderLetters);
	}
	int count = 0;
	order.groups[count++] = s_OrderLetters[group];
	for (int i = 0; i < AUTO_ORDER_GROUPS; i++)
	{
		if (old[i] != s_OrderLetters[group])
		{
			order.groups[count++] = old[i];
		}
	}
	order.groups[count] = '\0';
}

/**
 * Where an upgrade goes, 0 to AUTO_ORDER_RANKS - 1. Upgrades of one rank keep the plan's order. With a
 * group order the groups follow each other, each with its picks first; without one the picks lead the plan.
 */
int AutoOrder_Rank(AutoOrder order, int group, int id)
{
	int place = 0;
	for (int i = 0; order.groups[0] != '\0' && i < AUTO_ORDER_GROUPS; i++)
	{
		if (AutoOrder_GroupIndex(order.groups[i]) == group)
		{
			place = i;
		}
	}
	int pick = AutoOrder_PickAt(order, id);
	return place * (AUTO_ORDER_PICKS + 1) + (pick == -1 ? AUTO_ORDER_PICKS : pick);
}
