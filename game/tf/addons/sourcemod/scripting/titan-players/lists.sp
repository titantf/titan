// titan-players: the text after a command that opens a list (#1915). The search
// itself is in lists_pure.sp. And numbers kept in a menu, in hidden rows.

/** What the player typed after the command. `args` is 0 when a menu opens the list. False when there is no text. */
bool Lists_Typed(int args, char[] out, int maxlen)
{
	out[0] = '\0';
	if (args > 0)
	{
		GetCmdArgString(out, maxlen);
		StripQuotes(out);
		TrimString(out);
	}
	return out[0] != '\0';
}

/**
 * The players on this server that fit `typed` ("#12" is user id 12), best first, as user ids in
 * `hits`. Returns how many; a whole name goes before parts of other names.
 */
int Lists_Players(const char[] typed, ArrayList hits)
{
	hits.Clear();
	if (typed[0] == '#')
	{
		int target = GetClientOfUserId(StringToInt(typed[1]));
		if (Players_IsHuman(target))
		{
			hits.Push(GetClientUserId(target));
			return 1;
		}
	}
	ArrayList names = new ArrayList(ByteCountToCells(MAX_NAME_LENGTH));
	ArrayList users = new ArrayList();
	char name[MAX_NAME_LENGTH];
	int whole = 0; // the user id behind a name typed in full
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Players_IsHuman(i))
		{
			continue;
		}
		GetClientName(i, name, sizeof(name));
		if (whole == 0 && StrEqual(name, typed, false))
		{
			whole = GetClientUserId(i);
		}
		ReplaceString(name, sizeof(name), "|", " "); // splits names in a search
		names.PushString(name);
		users.Push(GetClientUserId(i));
	}
	if (whole != 0)
	{
		hits.Push(whole);
	}
	else
	{
		Lists_Find(names, typed, hits);
		for (int i = 0; i < hits.Length; i++)
		{
			hits.Set(i, users.Get(hits.Get(i)));
		}
	}
	delete names;
	delete users;
	return hits.Length;
}

/** Store an int in a menu as a hidden item (ITEMDRAW_IGNORE: never drawn or selectable). */
void PushMenuCell(Menu menu, const char[] key, int value)
{
	char info[32];
	Format(info, sizeof(info), "%s=%d", key, value);
	menu.AddItem(info, "", ITEMDRAW_IGNORE);
}

int MenuCell(Menu menu, const char[] key)
{
	char info[32], prefix[24];
	Format(prefix, sizeof(prefix), "%s=", key);
	for (int i = menu.ItemCount - 1; i >= 0; i--)
	{
		menu.GetItem(i, info, sizeof(info));
		if (StrContains(info, prefix) == 0)
		{
			return StringToInt(info[strlen(prefix)]);
		}
	}
	return 0;
}
