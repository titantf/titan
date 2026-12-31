// titan-server: when do several games that go silent make one group, and which stickybombs lie together (#1453)?
// No game calls, so tests/ can run it.

/** This many players who go silent together are a group. */
#define DROPGROUP_MIN 3
/** "Together": the last packets are at most this many seconds apart. */
#define DROPGROUP_WINDOW 5.0
/** A stickybomb this close to the middle of a pile belongs to it. */
#define DROPGROUP_PILE_RADIUS 256.0
#define DROPGROUP_PILES 32
/** Games that crash while they load a map: some load faster than others, so "together" is wider there. */
#define DROPLOADING_WINDOW 30.0
/** A game that joins and is silent for this many seconds loses its seat on a full server (#5270). The engine waits 300. */
#define DROPLOADING_GIVE_UP 180.0

enum DropGroupStep
{
	DropGroup_None, // one or two players: no group
	DropGroup_New,  // the group is complete enough: note the scene now
	DropGroup_Same  // one more player of the group that was noted already
}

/**
 * Somebody went silent, with the last packet at `newest`. `silent` holds the time of each player's last packet, 0 = answers.
 * `noted` is the newest drop of the group that was noted last, 0 = none: it moves on with the group, so one group is one line.
 */
DropGroupStep DropGroup_Step(const float[] silent, int count, float newest, float &noted)
{
	if (noted != 0.0 && newest - noted <= DROPGROUP_WINDOW)
	{
		noted = newest;
		return DropGroup_Same;
	}
	int together = 0;
	for (int i = 0; i < count; i++)
	{
		together += DropGroup_Has(silent[i], newest) ? 1 : 0;
	}
	if (together < DROPGROUP_MIN)
	{
		return DropGroup_None;
	}
	noted = newest;
	return DropGroup_New;
}

/** Is a player with the last packet at `silent` (0 = answers) one of the group whose newest drop is `newest`? */
bool DropGroup_Has(float silent, float newest)
{
	return silent != 0.0 && FloatAbs(newest - silent) <= DROPGROUP_WINDOW;
}

/** Is a last packet at `silent` (0 = answers, or an empty place) near the one at `noted`? */
bool DropLoading_Has(float silent, float noted)
{
	return silent != 0.0 && FloatAbs(noted - silent) <= DROPLOADING_WINDOW;
}

/** How many last packets in `gone` lie near `noted`, and the first and the last of them. */
int DropLoading_Together(const float[] gone, int count, float noted, float &first, float &last)
{
	int together = 0;
	for (int i = 0; i < count; i++)
	{
		if (!DropLoading_Has(gone[i], noted))
		{
			continue;
		}
		first = together == 0 || gone[i] < first ? gone[i] : first;
		last = together == 0 || gone[i] > last ? gone[i] : last;
		together++;
	}
	return together;
}

/**
 * A game that loaded a map is given up, with the last packet at `newest` (in `gone` already). True when this one makes
 * a new group. They are not given up in the order of their last packets, so `newest` can be older than `noted`.
 */
bool DropLoading_Step(const float[] gone, int count, float newest, float &noted)
{
	float first, last;
	if (DropLoading_Has(noted, newest) || DropLoading_Together(gone, count, newest, first, last) < DROPGROUP_MIN)
	{
		return false;
	}
	noted = newest;
	return true;
}

/**
 * Does a game that loads the map give its seat back now? `silent` is its last packet, 0 = answers. `entered`: they
 * played here before this map, so they keep the seat. `full`: nobody without Titan+ can join.
 */
bool DropLoading_IsGivenUp(float silent, float now, bool entered, bool full)
{
	return full && !entered && silent != 0.0 && now - silent >= DROPLOADING_GIVE_UP;
}

/** Puts a stickybomb in the pile it lies in, or starts a new one. Returns how many piles there are now. */
int DropGroup_AddToPile(const float at[3], float piles[][3], int[] sizes, int count)
{
	float distance;
	int pile = DropGroup_NearestPile(at, piles, count, distance);
	if (pile == -1 || (distance > DROPGROUP_PILE_RADIUS && count < DROPGROUP_PILES))
	{
		for (int i = 0; i < 3; i++)
		{
			piles[count][i] = at[i];
		}
		sizes[count] = 1;
		return count + 1;
	}
	sizes[pile]++;
	for (int i = 0; i < 3; i++)
	{
		piles[pile][i] += (at[i] - piles[pile][i]) / float(sizes[pile]);
	}
	return count;
}

/** The pile whose middle is nearest, -1 without piles. */
int DropGroup_NearestPile(const float at[3], const float piles[][3], int count, float &distance)
{
	int nearest = -1;
	distance = 0.0;
	for (int i = 0; i < count; i++)
	{
		float x = at[0] - piles[i][0], y = at[1] - piles[i][1], z = at[2] - piles[i][2];
		float away = SquareRoot(x * x + y * y + z * z);
		if (nearest == -1 || away < distance)
		{
			nearest = i;
			distance = away;
		}
	}
	return nearest;
}

/** Adds `part` when all of it fits and `spare` characters stay free. */
bool DropGroup_Append(char[] line, int maxlen, const char[] part, int spare = 0)
{
	int length = strlen(line);
	if (length + strlen(part) + spare >= maxlen)
	{
		return false;
	}
	strcopy(line[length], maxlen - length, part);
	return true;
}
