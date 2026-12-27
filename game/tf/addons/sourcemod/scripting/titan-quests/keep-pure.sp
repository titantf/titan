// Which slot a daily contract had before the list was read again. The slots
// follow the list of the API: when one is done or gone, the later ones move up
// a place, and what the player did so far in one life or in time moves along.
// No game calls, so tests/test-titan-objective-state.sp includes it.

static char s_sKeptId[QUESTS_MAX][QUEST_ID_LEN];

/** Slot `slot` holds contract `id` ("" for none) before the reload. */
void Keep_Set(int slot, const char[] id)
{
	strcopy(s_sKeptId[slot], QUEST_ID_LEN, id);
}

/** The slot contract `id` had before the reload, -1 when it is new. */
int Keep_Find(const char[] id)
{
	for (int slot = 0; slot < QUESTS_MAX && id[0] != '\0'; slot++)
	{
		if (StrEqual(s_sKeptId[slot], id))
		{
			return slot;
		}
	}
	return -1;
}
