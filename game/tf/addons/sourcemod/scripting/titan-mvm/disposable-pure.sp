// titan-mvm: the pure part of the limit on disposable sentries (#3467), no game state. Included before disposable.sp by
// titan-mvm.sp and by tests/test-titan-mvm-disposable.sp. Needs <sourcemod>.

/** Disposable sentries one player can have. The sigsegv extension miscounts a player's buildings from three on. */
#define DISPOSABLE_MOST 2

/**
 * How many levels of the upgrade may be bought by a player who has `total` sentries from it already. A level gives
 * `each` sentries: 1 in TF2's own list, 2 or 4 in others. The last level may go past the limit, or a list whose first
 * level gives 4 would sell none; what stands is limited when it is built.
 */
stock int Disposable_Levels(float total, float each, int wanted)
{
	int levels = 0;
	while (levels < wanted && RoundToNearest(total) < DISPOSABLE_MOST)
	{
		levels++;
		total += each < 1.0 ? 1.0 : each;
	}
	return levels;
}

/** The place of the oldest one, by the time each was built; -1 when no more stand than allowed. */
stock int Disposable_TooOld(const float[] built, int count, int most)
{
	if (count <= most)
	{
		return -1;
	}
	int oldest = 0;
	for (int i = 1; i < count; i++)
	{
		if (built[i] < built[oldest])
		{
			oldest = i;
		}
	}
	return oldest;
}
