// Tests of the snow (titan-seasonal/snowfall_pure.sp, titantf/titan#1326): the
// limits on its boxes and flakes, where a box may go and when the snow turns
// itself off. Part of test-titan-seasonal.sp, which includes it.

static float s_flCells[(SNOWBOX_GRID + 1) * (SNOWBOX_GRID + 1)];

void Snowfall_RunTests()
{
	Tests_Run("Snow limits", Test_SnowLimits);
	Tests_Run("Snow box size", Test_SnowBoxSize);
	Tests_Run("Snow open ground", Test_SnowGround);
	Tests_Run("Snow one box", Test_SnowOneBox);
	Tests_Run("Snow boxes never overlap", Test_SnowNoOverlap);
	Tests_Run("Snow biggest map", Test_SnowBiggestMap);
	Tests_Run("Snow close to a player", Test_SnowNear);
	Tests_Run("Snow bigger flakes", Test_SnowFlakes);
	Tests_Run("Snow on MvM maps last", Test_SnowMaps);
	Tests_Run("Snow drop reasons", Test_SnowDropReasons);
	Tests_Run("Snow off after a group drop", Test_SnowGroupDrop);
}

/** Every cell of the grid at one height; SNOWBOX_CLOSED for none open. */
static void FillCells(float ground)
{
	for (int i = 0; i < sizeof(s_flCells); i++)
	{
		s_flCells[i] = ground;
	}
}

static void OpenCells(int x, int y, int wide, int tall, float ground)
{
	for (int i = x; i < x + wide; i++)
	{
		for (int j = y; j < y + tall; j++)
		{
			s_flCells[SnowBox_At(i, j)] = ground;
		}
	}
}

void Test_SnowLimits()
{
	AssertEq("TF2's snowfall, the type with a limit", SNOWBOX_TYPE, 3);
	AssertEq("flakes a player", SNOWBOX_FLAKES, 500);
	AssertTrue("all boxes fit the client's list", SNOWBOX_MAX <= SNOWBOX_CLIENT_LIST);
	AssertTrue("the longest box is its cells", SNOWBOX_SIDE == SNOWBOX_CELL * float(SNOWBOX_SPAN));
	AssertTrue("a box is far smaller than the world", SNOWBOX_SIDE <= 4096.0 && SNOWBOX_HEIGHT <= 4096.0);
}

void Test_SnowBoxSize()
{
	float mins[3], maxs[3];
	maxs[0] = 2048.0;
	maxs[1] = 1024.0;
	maxs[2] = 1536.0;
	AssertTrue("a real box", SnowBox_Allowed(3, 0, mins, maxs));
	AssertTrue("the last box", SnowBox_Allowed(3, SNOWBOX_MAX - 1, mins, maxs));
	AssertFalse("one box too many", SnowBox_Allowed(3, SNOWBOX_MAX, mins, maxs));
	for (int type = 0; type < 8; type++)
	{
		AssertEq("only type 3", SnowBox_Allowed(type, 0, mins, maxs), type == 3);
	}
	maxs[0] = 2304.0;
	AssertFalse("too wide", SnowBox_Allowed(3, 0, mins, maxs));
	maxs[0] = 64.0;
	AssertFalse("too narrow", SnowBox_Allowed(3, 0, mins, maxs));
	maxs[0] = 2048.0;
	maxs[2] = 1600.0;
	AssertFalse("too high", SnowBox_Allowed(3, 0, mins, maxs));
	maxs[2] = 64.0;
	AssertFalse("too low", SnowBox_Allowed(3, 0, mins, maxs));
	maxs[2] = -512.0;
	AssertFalse("inside out", SnowBox_Allowed(3, 0, mins, maxs));
	for (int axis = 0; axis < 3; axis++)
	{
		mins[axis] = -16384.0;
		maxs[axis] = 16384.0;
	}
	AssertFalse("the old box, the size of the world", SnowBox_Allowed(3, 0, mins, maxs));
	AssertFalse("... of the type without a limit", SnowBox_Allowed(1, 0, mins, maxs));
}

void Test_SnowGround()
{
	AssertTrue("level", SnowBox_Cell(64.0, 64.0, 64.0, 64.0) == 64.0);
	AssertTrue("a slope: its lowest corner", SnowBox_Cell(64.0, 32.0, 64.0, 96.0) == 32.0);
	AssertTrue("a cliff", SnowBox_Cell(0.0, 0.0, 0.0, 65.0) == SNOWBOX_CLOSED);
	AssertTrue("a roof over one corner", SnowBox_Cell(0.0, 0.0, SNOWBOX_CLOSED, 0.0) == SNOWBOX_CLOSED);
	AssertTrue("a roof over the first corner", SnowBox_Cell(SNOWBOX_CLOSED, 0.0, 0.0, 0.0) == SNOWBOX_CLOSED);
}

void Test_SnowOneBox()
{
	int x, y, wide, tall;
	float ground;
	FillCells(SNOWBOX_CLOSED);
	AssertEq("no open ground", SnowBox_Take(s_flCells, 20, 20, x, y, wide, tall, ground), 0);
	OpenCells(1, 1, 5, 3, 0.0);
	AssertEq("a spot too small", SnowBox_Take(s_flCells, 20, 20, x, y, wide, tall, ground), 0);
	OpenCells(8, 6, 6, 3, 16.0);
	s_flCells[SnowBox_At(9, 7)] = -16.0;
	AssertEq("the yard", SnowBox_Take(s_flCells, 20, 20, x, y, wide, tall, ground), 18);
	AssertTrue("where it is", x == 8 && y == 6 && wide == 6 && tall == 3);
	AssertTrue("down to its lowest ground", ground == -16.0);
	AssertEq("the yard is taken", SnowBox_Take(s_flCells, 20, 20, x, y, wide, tall, ground), 0);

	// Two levels next to each other: a box never spans both.
	FillCells(SNOWBOX_CLOSED);
	OpenCells(0, 0, 5, 4, 0.0);
	OpenCells(5, 0, 4, 4, 256.0);
	AssertEq("the lower level", SnowBox_Take(s_flCells, 10, 10, x, y, wide, tall, ground), 20);
	AssertTrue("... only", x == 0 && wide == 5 && ground == 0.0);
	AssertEq("the upper level", SnowBox_Take(s_flCells, 10, 10, x, y, wide, tall, ground), 16);
	AssertTrue("... only", x == 5 && wide == 4 && ground == 256.0);
}

void Test_SnowNoOverlap()
{
	bool taken[(SNOWBOX_GRID + 1) * (SNOWBOX_GRID + 1)];
	int x, y, wide, tall, boxes, cells;
	float ground;
	FillCells(0.0);
	OpenCells(7, 3, 2, 9, SNOWBOX_CLOSED); // a building in the middle
	int got;
	while ((got = SnowBox_Take(s_flCells, 20, 15, x, y, wide, tall, ground)) > 0)
	{
		boxes++;
		cells += got;
		AssertEq("its cells", got, wide * tall);
		AssertTrue("inside the grid", x >= 0 && y >= 0 && x + wide <= 20 && y + tall <= 15);
		AssertTrue("not too big", wide <= SNOWBOX_SPAN && tall <= SNOWBOX_SPAN);
		for (int i = x; i < x + wide; i++)
		{
			for (int j = y; j < y + tall; j++)
			{
				AssertFalse("not in another box", taken[SnowBox_At(i, j)]);
				AssertFalse("not in the building", (i == 7 || i == 8) && j >= 3 && j < 12);
				taken[SnowBox_At(i, j)] = true;
			}
		}
	}
	AssertTrue("a few boxes", boxes >= 2 && boxes <= SNOWBOX_MAX);
	AssertTrue("most of the open ground", cells >= 240 && cells <= 282);
}

void Test_SnowBiggestMap()
{
	// Every cell of the grid open: every box is as big as it gets and still allowed.
	int x, y, wide, tall;
	float ground, mins[3], maxs[3];
	FillCells(0.0);
	for (int box = 0; box < SNOWBOX_MAX; box++)
	{
		AssertEq("a full box", SnowBox_Take(s_flCells, SNOWBOX_GRID, SNOWBOX_GRID, x, y, wide, tall, ground), SNOWBOX_SPAN * SNOWBOX_SPAN);
		maxs[0] = float(wide) * SNOWBOX_CELL;
		maxs[1] = float(tall) * SNOWBOX_CELL;
		maxs[2] = SNOWBOX_HEIGHT;
		AssertTrue("allowed", SnowBox_Allowed(SNOWBOX_TYPE, box, mins, maxs));
	}
}

static bool Near(float x, float y, float z)
{
	float eye[3], mins[3], maxs[3];
	eye[0] = x;
	eye[1] = y;
	eye[2] = z;
	maxs[0] = 1024.0;
	maxs[1] = 512.0;
	maxs[2] = 1536.0;
	return SnowBox_Near(eye, mins, maxs);
}

void Test_SnowNear()
{
	AssertTrue("in the yard", Near(500.0, 200.0, 68.0));
	AssertTrue("a step outside it", Near(-100.0, 200.0, 68.0));
	AssertTrue("lower ground next to it", Near(1100.0, 600.0, -40.0));
	AssertFalse("deep in the building", Near(-200.0, 200.0, 68.0));
	AssertFalse("... on the other side", Near(500.0, 700.0, 68.0));
	AssertFalse("in the cellar", Near(500.0, 200.0, -100.0));
	AssertFalse("over the snow", Near(500.0, 200.0, 1600.0));
}

void Test_SnowFlakes()
{
	AssertEq("the most a player gets", SnowFlake_Most(SNOWFLAKE_RATE, SNOWFLAKE_SPEED, SNOWFLAKE_FALL), SNOWFLAKE_MAX);
	AssertTrue("far under the 2,400 of the old snow", SNOWFLAKE_MAX <= 150);
	AssertTrue("nothing close to the eyes", SnowFlake_Nearest() >= SNOWFLAKE_CLEAR);
	AssertTrue("no bigger than TF2's own", SNOWFLAKE_SIZE <= 1.0);
	AssertEq("flakes that never fall are never made", SnowFlake_Most(80, 0, 300), 0);
	float velocity[3], ahead[2];
	SnowFlake_Ahead(0.0, velocity, true, ahead);
	AssertTrue("in front", FloatAbs(ahead[0] - SNOWFLAKE_AHEAD) < 0.1 && FloatAbs(ahead[1]) < 0.1);
	SnowFlake_Ahead(90.0, velocity, true, ahead);
	AssertTrue("turned left", FloatAbs(ahead[0]) < 0.1 && FloatAbs(ahead[1] - SNOWFLAKE_AHEAD) < 0.1);
	velocity[0] = 300.0;
	SnowFlake_Ahead(0.0, velocity, true, ahead);
	AssertTrue("running", FloatAbs(ahead[0] - SNOWFLAKE_AHEAD - 300.0 * SNOWFLAKE_LEAD) < 0.1);
	SnowFlake_Ahead(0.0, velocity, false, ahead);
	AssertTrue("not counted next to a wall", FloatAbs(ahead[0] - SNOWFLAKE_AHEAD) < 0.1);
	velocity[1] = 3000.0;
	SnowFlake_Ahead(180.0, velocity, true, ahead);
	ahead[0] += SNOWFLAKE_AHEAD;
	AssertTrue("a rocket jump: not out of sight", FloatAbs(SquareRoot(ahead[0] * ahead[0] + ahead[1] * ahead[1]) - SNOWFLAKE_LEAD_MAX) < 0.1);
}

void Test_SnowMaps()
{
	AssertFalse("off", Snowfall_ForMap(0, false));
	AssertFalse("off on MvM", Snowfall_ForMap(0, true));
	AssertTrue("1: a normal map", Snowfall_ForMap(1, false));
	AssertFalse("1: not on MvM", Snowfall_ForMap(1, true));
	AssertTrue("2: a normal map", Snowfall_ForMap(2, false));
	AssertTrue("2: MvM too", Snowfall_ForMap(2, true));
}

void Test_SnowDropReasons()
{
	AssertTrue("time out", SnowWatch_IsDrop("#TF_MM_Generic_TimedOut timed out"));
	AssertTrue("time out by name", SnowWatch_IsDrop("Somebody timed out"));
	AssertTrue("overflow", SnowWatch_IsDrop("Client 5 overflowed reliable channel."));
	AssertFalse("left", SnowWatch_IsDrop("Disconnect by user."));
	AssertFalse("kicked", SnowWatch_IsDrop("Kicked by Console"));
	AssertFalse("no reason", SnowWatch_IsDrop(""));
}

void Test_SnowGroupDrop()
{
	int quiet[SNOWWATCH_DROPS];
	AssertFalse("the first", SnowWatch_Group(quiet, 1000));
	AssertFalse("61 seconds later", SnowWatch_Group(quiet, 1061));
	AssertTrue("60 seconds later", SnowWatch_Group(quiet, 1121));
	AssertTrue("the same second", SnowWatch_Group(quiet, 1121));
	AssertFalse("much later", SnowWatch_Group(quiet, 5000));
	// 28 December (#4268): they left 34 s apart, but the games went quiet 134 s apart.
	AssertFalse("quiet long before the last one", SnowWatch_Group(quiet, 5000 - 134));
	AssertTrue("quiet a minute before one that left earlier", SnowWatch_Group(quiet, 5000 - 60));
	// Others leave in between: the pair still counts.
	for (int i = 1; i < SNOWWATCH_DROPS; i++)
	{
		AssertFalse("one by one", SnowWatch_Group(quiet, 10000 + i * 100));
	}
	AssertTrue("the first of many", SnowWatch_Group(quiet, 10100 - 30));
}
