// titan-seasonal: the pure part of the snow (titantf/titan#1326): which boxes
// it falls in and when it turns itself off. Included before weather.sp, and by
// tests/test-titan-seasonal.sp. Needs <sourcemod> first.
//
// The numbers of the client come from Valve's public source (c_effects.cpp).

#define SNOWBOX_TYPE         3        // func_precipitation "snowfall": the only type with a limit on its flakes
#define SNOWBOX_FLAKES       500      // the client stops at this many (r_SnowParticles), however many boxes there are
#define SNOWBOX_CLIENT_LIST  32       // boxes the client looks at (MAX_SNOW_LIST)
#define SNOWBOX_MAX          24       // boxes we make, each one entity
#define SNOWBOX_CELL         128.0    // the grid open ground is found on
#define SNOWBOX_GRID         96       // most cells along one side of the grid
#define SNOWBOX_SPAN         16       // most cells along one side of a box
#define SNOWBOX_SIDE         2048.0   // the longest side of a box: SNOWBOX_SPAN cells
#define SNOWBOX_HEIGHT       1536.0   // the client only makes flakes within 1024 units of the player
#define SNOWBOX_HEIGHT_MIN   128.0
#define SNOWBOX_STEP         64.0     // ground in one box is this level, so no room under it gets snow
#define SNOWBOX_CELLS_MIN    16       // smaller spots are not worth an entity
#define SNOWBOX_CLOSED       -99999.0 // a corner or cell without open sky
#define SNOWBOX_NEAR         128.0    // a player this close to a box stands in the snow
#define SNOWBOX_UNDER        64.0     // ... and this far under its ground

// The bigger flakes around each player (weather_snow.sp): one env_smokestack.
#define SNOWFLAKE_RATE       30       // a second
#define SNOWFLAKE_SPEED      60       // units a second, straight down
#define SNOWFLAKE_FALL       300      // units, then a flake is gone
#define SNOWFLAKE_MAX        150      // so never more than this many a player
#define SNOWFLAKE_SIZE       0.7      // TF2's own snowfall starts at 1 with the same picture
#define SNOWFLAKE_SPREAD     400.0    // they start on a ring this wide (its radius) ...
#define SNOWFLAKE_DRIFT      25.0     // ... and drift sideways at most this fast
#define SNOWFLAKE_UP         170.0    // they start this far over the eyes
#define SNOWFLAKE_AHEAD      100.0    // the middle of the ring is this far in front of the player
#define SNOWFLAKE_LEAD       0.5      // ... and this many seconds ahead of a running one
#define SNOWFLAKE_LEAD_MAX   250.0    // at most this far for it
#define SNOWFLAKE_CLEAR      150.0    // no flake comes closer to the eyes of a player who stands still

#define SNOWWATCH_SECONDS    60       // two games that go quiet this close together turn the snow off
#define SNOWWATCH_DROPS      8        // drops that are remembered

/** The place of a corner or a cell in its list. */
int SnowBox_At(int x, int y)
{
	return x * (SNOWBOX_GRID + 1) + y;
}

/**
 * The ground of a cell, from the ground under its four corners: the lowest one,
 * or SNOWBOX_CLOSED when a corner is under a roof or the ground is not level.
 */
float SnowBox_Cell(float a, float b, float c, float d)
{
	float corners[4];
	corners[0] = a;
	corners[1] = b;
	corners[2] = c;
	corners[3] = d;
	float low = a, high = a;
	for (int i = 0; i < 4; i++)
	{
		if (corners[i] == SNOWBOX_CLOSED)
		{
			return SNOWBOX_CLOSED;
		}
		low = corners[i] < low ? corners[i] : low;
		high = corners[i] > high ? corners[i] : high;
	}
	return high - low > SNOWBOX_STEP ? SNOWBOX_CLOSED : low;
}

/** How many cells from (x, y) on, `stepX` and `stepY` further each time, are open and level with `ground`. */
static int SnowBox_Run(const float[] cells, int x, int y, int stepX, int stepY, int most, float ground)
{
	int at = SnowBox_At(x, y), step = SnowBox_At(stepX, stepY), run = 0;
	while (run < most)
	{
		float cell = cells[at];
		if (cell == SNOWBOX_CLOSED || cell - ground > SNOWBOX_STEP || ground - cell > SNOWBOX_STEP)
		{
			break;
		}
		run++;
		at += step;
	}
	return run;
}

/**
 * The biggest rectangle of open, level cells that is left, at most SNOWBOX_SPAN
 * cells a side. Takes its cells off the list, so boxes never overlap. Returns
 * how many cells it has, 0 when nothing worth a box is left.
 */
int SnowBox_Take(float[] cells, int wide, int tall, int &boxX, int &boxY, int &boxWide, int &boxTall, float &ground)
{
	int best = 0;
	for (int x = 0; x < wide; x++)
	{
		for (int y = 0; y < tall; y++)
		{
			float start = cells[SnowBox_At(x, y)];
			if (start == SNOWBOX_CLOSED)
			{
				continue;
			}
			int most = SnowBox_Run(cells, x, y, 0, 1, tall - y < SNOWBOX_SPAN ? tall - y : SNOWBOX_SPAN, start);
			int widest = SnowBox_Run(cells, x, y, 1, 0, wide - x < SNOWBOX_SPAN ? wide - x : SNOWBOX_SPAN, start);
			for (int w = 1; w <= widest; w++)
			{
				most = SnowBox_Run(cells, x + w - 1, y, 0, 1, most, start);
				if (widest * most <= best)
				{
					break; // nothing from here can be bigger
				}
				if (w * most > best)
				{
					best = w * most;
					boxX = x;
					boxY = y;
					boxWide = w;
					boxTall = most;
				}
			}
		}
	}
	if (best < SNOWBOX_CELLS_MIN)
	{
		return 0;
	}
	ground = cells[SnowBox_At(boxX, boxY)];
	for (int x = boxX; x < boxX + boxWide; x++)
	{
		for (int y = boxY; y < boxY + boxTall; y++)
		{
			float cell = cells[SnowBox_At(x, y)];
			ground = cell < ground ? cell : ground;
			cells[SnowBox_At(x, y)] = SNOWBOX_CLOSED;
		}
	}
	return best;
}

/** The last check before an entity is made: only the limited type, only a real box, never the size of a map. */
bool SnowBox_Allowed(int type, int made, const float mins[3], const float maxs[3])
{
	if (type != SNOWBOX_TYPE || made < 0 || made >= SNOWBOX_MAX)
	{
		return false;
	}
	for (int axis = 0; axis < 2; axis++)
	{
		float side = maxs[axis] - mins[axis];
		if (side < SNOWBOX_CELL || side > SNOWBOX_SIDE)
		{
			return false;
		}
	}
	float height = maxs[2] - mins[2];
	return height >= SNOWBOX_HEIGHT_MIN && height <= SNOWBOX_HEIGHT;
}

/** The eyes at `eye` are in the snow of this box or right next to it. */
bool SnowBox_Near(const float eye[3], const float mins[3], const float maxs[3])
{
	return eye[0] > mins[0] - SNOWBOX_NEAR && eye[0] < maxs[0] + SNOWBOX_NEAR
		&& eye[1] > mins[1] - SNOWBOX_NEAR && eye[1] < maxs[1] + SNOWBOX_NEAR
		&& eye[2] > mins[2] - SNOWBOX_UNDER && eye[2] < maxs[2];
}

/** Flakes of an env_smokestack that can be alive at once. */
int SnowFlake_Most(int rate, int speed, int fall)
{
	return speed > 0 ? rate * fall / speed : 0;
}

/** The closest a flake can come to the eyes of a player who stands still, over its whole fall (for the test). */
stock float SnowFlake_Nearest()
{
	float nearest = SNOWFLAKE_SPREAD;
	for (int fallen = 0; fallen <= SNOWFLAKE_FALL; fallen += 5)
	{
		// The drift is along x and along y, so at most the root of 2 times as far.
		float side = SNOWFLAKE_SPREAD - SNOWFLAKE_AHEAD - SNOWFLAKE_DRIFT * 1.4143 * fallen / SNOWFLAKE_SPEED;
		float up = SNOWFLAKE_UP - fallen;
		float far = SquareRoot((side > 0.0 ? side * side : 0.0) + up * up);
		nearest = far < nearest ? far : nearest;
	}
	return nearest;
}

/** How far ahead (x and y) the flakes of a player who looks along `yaw` fall; `moving` counts their speed too. */
void SnowFlake_Ahead(float yaw, const float velocity[3], bool moving, float ahead[2])
{
	float lead[2];
	if (moving)
	{
		lead[0] = velocity[0] * SNOWFLAKE_LEAD;
		lead[1] = velocity[1] * SNOWFLAKE_LEAD;
		float far = SquareRoot(lead[0] * lead[0] + lead[1] * lead[1]);
		if (far > SNOWFLAKE_LEAD_MAX)
		{
			lead[0] *= SNOWFLAKE_LEAD_MAX / far;
			lead[1] *= SNOWFLAKE_LEAD_MAX / far;
		}
	}
	ahead[0] = lead[0] + Cosine(DegToRad(yaw)) * SNOWFLAKE_AHEAD;
	ahead[1] = lead[1] + Sine(DegToRad(yaw)) * SNOWFLAKE_AHEAD;
}

/** May it snow with titan_weather_snowfall on `setting`: 1 is every map but Mann vs. Machine, 2 those too (they come last in the trial). */
bool Snowfall_ForMap(int setting, bool mvm)
{
	return setting >= (mvm ? 2 : 1);
}

/** The player's game stopped answering (a crash looks like this), and they did not just leave. */
bool SnowWatch_IsDrop(const char[] reason)
{
	return StrContains(reason, "timed out", false) != -1 || StrContains(reason, "overflow", false) != -1;
}

/**
 * The game of a player who dropped went quiet at `at` (seconds): true when another one did within SNOWWATCH_SECONDS,
 * before or after it. Players leave up to minutes after that moment and in any order (#4268), so the last
 * SNOWWATCH_DROPS moments are kept; 0 is an empty place.
 */
bool SnowWatch_Group(int quiet[SNOWWATCH_DROPS], int at)
{
	bool group = false;
	int oldest = 0;
	for (int i = 0; i < SNOWWATCH_DROPS; i++)
	{
		int apart = quiet[i] > at ? quiet[i] - at : at - quiet[i];
		group = group || (quiet[i] > 0 && apart <= SNOWWATCH_SECONDS);
		oldest = quiet[i] < quiet[oldest] ? i : oldest;
	}
	quiet[oldest] = at;
	return group;
}
