// The groups of the map list that have a map for one player to nominate right now (titantf/titan#7083).
//
// The nomination menu asks for a group first. When only one group has such a map, that menu is a step for nothing and its
// maps come at once. It is worked out each time the menu opens: a season, a nomination, a player's admin flags or a new map
// list can change it.
#if defined _umc_groups_included
	#endinput
#endif
#define _umc_groups_included

#define NOMINATE_ADMINFLAG_KEY "nominate_flags"

/** Whether the map is nominated already: UMC_IsMapNominated, or the stand-in of a test. */
typedef UMC_NominatedCheck = function bool (const char[] map, const char[] group);

/**
 * Whether a player with the admin flags `flags` can nominate a map of `group`. `needed` are the flags for a map when the list
 * names none for it or its group. Leaves `list` at its root.
 */
stock bool UMC_IsGroupFree(Handle list, const char[] group, int flags, const char[] needed, UMC_NominatedCheck nominated)
{
	char groupNeeds[64], mapNeeds[64], map[PLATFORM_MAX_PATH], nomGroup[PLATFORM_MAX_PATH];
	bool isFree, taken;

	KvRewind(list);
	if (KvJumpToKey(list, group))
	{
		KvGetString(list, NOMINATE_ADMINFLAG_KEY, groupNeeds, sizeof(groupNeeds), needed);
		KvGetString(list, "nominate_group", nomGroup, sizeof(nomGroup)); // its nominations are kept under this name
		if (nomGroup[0] == '\0')
		{
			strcopy(nomGroup, sizeof(nomGroup), group);
		}

		if (KvGotoFirstSubKey(list))
		{
			do
			{
				KvGetString(list, NOMINATE_ADMINFLAG_KEY, mapNeeds, sizeof(mapNeeds), groupNeeds);
				if (mapNeeds[0] != '\0' && !(flags & ReadFlagString(mapNeeds)))
				{
					continue;
				}

				KvGetSectionName(list, map, sizeof(map));
				Call_StartFunction(INVALID_HANDLE, nominated);
				Call_PushString(map);
				Call_PushString(nomGroup);
				Call_Finish(taken);
				isFree = !taken;
			}
			while (!isFree && KvGotoNextKey(list));
		}
	}
	KvRewind(list);
	return isFree;
}

/** Those of `groups` that UMC_IsGroupFree lets through, in the same order. The caller closes the array. */
stock Handle UMC_FreeGroups(Handle list, Handle groups, int flags, const char[] needed, UMC_NominatedCheck nominated)
{
	Handle result = CreateArray(ByteCountToCells(PLATFORM_MAX_PATH));
	char group[PLATFORM_MAX_PATH];
	int size = GetArraySize(groups);
	for (int i = 0; i < size; i++)
	{
		GetArrayString(groups, i, group, sizeof(group));
		if (UMC_IsGroupFree(list, group, flags, needed, nominated))
		{
			PushArrayString(result, group);
		}
	}
	return result;
}

/** Whether there is nothing to choose: `groups` has one group, which goes into `group`. */
stock bool UMC_OnlyGroup(Handle groups, char[] group, int maxlen)
{
	if (GetArraySize(groups) != 1)
	{
		return false;
	}
	GetArrayString(groups, 0, group, maxlen);
	return true;
}
