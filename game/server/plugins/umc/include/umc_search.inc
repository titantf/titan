// Nominating by a part of a map's name (titantf/titan#7047).
//
// The map list names a Workshop map "workshop_<id>" and keeps its real name in "display", and upstream takes only the full
// name from the list: "nominate tf2ware" found nothing. UMC_SearchMaps looks through both names of every map.
// titan-mapfetch asks it too, so it does not try to download a map for a part of a name.
#if defined _umc_search_included
	#endinput
#endif
#define _umc_search_included

#define UMC_SEARCH_LINE 120 // characters of map names in one chat line

/** 2: `typed` is the map's name in the list or its display name, 1: it is a part of one of them, 0: neither. */
stock int UMC_NameMatch(const char[] typed, const char[] map, const char[] display)
{
	if (typed[0] == '\0')
	{
		return 0;
	}
	char name[PLATFORM_MAX_PATH];
	strcopy(name, sizeof(name), display);
	int cut = FindCharInString(name, '('); // "gg_hydro_v18 (Gun Game VScript)"
	if (cut != -1)
	{
		name[cut] = '\0';
	}
	TrimString(name);
	if (StrEqual(map, typed, false) || StrEqual(name, typed, false))
	{
		return 2;
	}
	return (StrContains(map, typed, false) != -1 || StrContains(name, typed, false) != -1) ? 1 : 0;
}

/**
 * Finds the maps of a map list that have `typed` in their name, each once, also when it is in more groups.
 * `maps` gets their names in the list, `names` what players know them by. A full name gives that map alone
 * and sets `whole`. Returns how many there are.
 */
stock int UMC_SearchMaps(Handle list, const char[] typed, ArrayList maps, ArrayList names, bool &whole)
{
	char map[PLATFORM_MAX_PATH], display[PLATFORM_MAX_PATH];
	whole = false;
	maps.Clear();
	names.Clear();
	KvRewind(list);
	if (!KvGotoFirstSubKey(list))
	{
		return 0;
	}
	do
	{
		if (!KvGotoFirstSubKey(list))
		{
			continue;
		}
		do
		{
			KvGetSectionName(list, map, sizeof(map));
			KvGetString(list, "display", display, sizeof(display));
			int match = UMC_NameMatch(typed, map, display);
			if (match == 0 || (match == 1 && maps.FindString(map) != -1))
			{
				continue;
			}
			if (match == 2)
			{
				whole = true;
				maps.Clear();
				names.Clear();
			}
			if (display[0] == '\0')
			{
				strcopy(display, sizeof(display), map);
			}
			maps.PushString(map);
			names.PushString(display);
		}
		while (!whole && KvGotoNextKey(list));
		KvGoBack(list);
	}
	while (!whole && KvGotoNextKey(list));
	KvRewind(list);
	return maps.Length;
}

/** The names for one chat line, "a, b, c and 12 more". */
stock void UMC_SearchLine(ArrayList names, char[] line, int maxlen)
{
	char name[PLATFORM_MAX_PATH];
	line[0] = '\0';
	for (int i = 0; i < names.Length; i++)
	{
		names.GetString(i, name, sizeof(name));
		if (i > 0 && strlen(line) + strlen(name) > UMC_SEARCH_LINE)
		{
			Format(line, maxlen, "%s and %d more", line, names.Length - i);
			return;
		}
		Format(line, maxlen, "%s%s%s", line, i > 0 ? ", " : "", name);
	}
}
