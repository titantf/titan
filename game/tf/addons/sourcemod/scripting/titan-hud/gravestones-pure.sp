// titan-hud: the pure parts of the gravestones (#255), tested by
// tests/test-titan-gravestones.sp: which of the server's few stones a death
// gets, and which stones' annotations a player sees.

/**
 * The stone a death of `owner` (userid) gets: their own standing one (one per
 * player), else a free one (owner 0), else the one that would go first.
 */
int Grave_PickSlot(const int[] owners, const float[] until, int count, int owner)
{
	int free = -1;
	int oldest = 0;
	for (int i = 0; i < count; i++)
	{
		if (owners[i] == owner)
		{
			return i;
		}
		if (owners[i] == 0)
		{
			if (free == -1)
			{
				free = i;
			}
		}
		else if (owners[oldest] == 0 || until[i] < until[oldest])
		{
			oldest = i;
		}
	}
	return free != -1 ? free : oldest;
}

/**
 * The stones whose annotations a player at `eye` sees, a bit each (#1571): of
 * those in `sight` within `range`, the nearest first, at most `most`, none
 * closer than `apart` to one picked before it, so no two cover each other. A
 * stone in `shown` (on their screen now) counts as `keep` nearer than it is:
 * two at about the same distance do not take turns.
 */
int Grave_PickNear(const float spots[][3], int count, const float eye[3], int sight, int shown, float range, float keep,
	float apart, int most)
{
	int picked = 0;
	int left = sight;
	for (int n = 0; n < most; n++)
	{
		int best = -1;
		float nearest = range;
		for (int i = 0; i < count; i++)
		{
			if (!(left & (1 << i)))
			{
				continue;
			}
			float far = Grave_Apart(spots[i], eye);
			if (shown & (1 << i))
			{
				far -= keep;
			}
			if (far <= nearest)
			{
				best = i;
				nearest = far;
			}
		}
		if (best == -1)
		{
			break;
		}
		picked |= 1 << best;
		for (int i = 0; i < count; i++)
		{
			if (Grave_Apart(spots[i], spots[best]) < apart)
			{
				left &= ~(1 << i);
			}
		}
	}
	return picked;
}

static float Grave_Apart(const float[] a, const float[] b)
{
	float x = a[0] - b[0];
	float y = a[1] - b[1];
	float z = a[2] - b[2];
	return SquareRoot(x * x + y * y + z * z);
}
