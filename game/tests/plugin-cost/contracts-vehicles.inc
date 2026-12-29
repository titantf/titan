
// ---------------------------------------------------------------------------
// Only in contracts-scenes of game/tests/plugin-cost.sh: contracts.sh puts this at the end of its copy of
// TF2_DrivableVehicles.sp. Nothing here runs by itself, so the numbers of the plugin stay its own: contracts.sp sends
// pctv_keep once a second while a scene has cars, and what that takes has the name Command_TestKeep.
//
//   pctv_keep <cars> <people in each>   puts cars where there is room and fills their seats; the first half of the cars
//                                       drives in circles, the drivers of the others press nothing. 0 0 ends it
//   pctv_count                          what the cars did, for the log of the scene
// ---------------------------------------------------------------------------

#define TEST_CARS 8
#define TEST_SPEED 150.0 // a circle of about 170 units
#define TEST_APART 400.0
#define TEST_JUMP 400.0  // more than this in a second is a new place, not a drive

int g_iTestCar[TEST_CARS];
int g_iTestHold[MAX_HOOK_ENTITIES]; // the buttons its driver presses
float g_flTestHome[TEST_CARS][3];
float g_flTestAt[TEST_CARS][3];
float g_flTestDriven;
int g_iTestTries, g_iTestKeeps;
bool g_bTestSafe[MAXPLAYERS + 1];

void Test_VehiclesInit()
{
	RegServerCmd("pctv_keep", Command_TestKeep);
	RegServerCmd("pctv_count", Command_TestVehicles);
}

/** The buttons for DriveVehicle, in place of those of the bot, which knows nothing of cars. */
int Test_Drive(int client, int iVehicle)
{
	int hold = g_iTestHold[iVehicle];
	return g_fPlayerData[client][0] >= TEST_SPEED ? hold & ~IN_FORWARD : hold;
}

Action Command_TestKeep(int args)
{
	int cars = GetCmdArgInt(1), people = GetCmdArgInt(2);
	if (cars <= 0)
	{
		Test_End();
		return Plugin_Handled;
	}
	g_iTestKeeps++;
	for (int i = 0; i < cars && i < TEST_CARS; i++)
	{
		int iVehicle = g_iTestCar[i] == 0 ? -1 : EntRefToEntIndex(g_iTestCar[i]);
		if (iVehicle <= MaxClients)
		{
			iVehicle = Test_NewCar(i);
			if (iVehicle == -1)
			{
				continue; // again in a second: the bots have moved by then
			}
		}
		Test_LookAtCar(i, iVehicle, i < cars / 2);
		for (int iSeat = 1; iSeat <= people && iSeat <= SEATS; iSeat++)
		{
			int client = g_iVehicleData[iVehicle][iSeat] == 0 ? Test_BotOnFoot() : 0;
			if (client != 0)
			{
				Test_Seat(client, iVehicle, iSeat);
			}
		}
	}
	return Plugin_Handled;
}

/** How far it drove, and what its driver does in the next second. */
void Test_LookAtCar(int i, int iVehicle, bool drives)
{
	float at[3], angle[3];
	GetEntPropVector(iVehicle, Prop_Send, "m_vecOrigin", at);
	GetEntPropVector(iVehicle, Prop_Send, "m_angRotation", angle);
	float moved = GetVectorDistance(at, g_flTestAt[i]);
	g_flTestDriven += drives && moved < TEST_JUMP ? moved : 0.0;
	g_flTestAt[i] = at;
	if (at[2] < g_flTestHome[i][2] - 500.0) // off the edge of the map's middle
	{
		TeleportEntity(iVehicle, g_flTestHome[i], view_as<float>({ 0.0, 0.0, 0.0 }), view_as<float>({ 0.0, 0.0, 0.0 }));
	}
	bool tipped = FloatAbs(angle[0]) >= 60.0 || FloatAbs(angle[2]) >= 45.0; // as in DriveVehicle
	g_iTestHold[iVehicle] = tipped ? IN_RELOAD : (drives ? IN_FORWARD | IN_MOVELEFT : 0);
}

/** A car around a bot that stands in the open, which becomes its driver. -1 when nobody does now. */
int Test_NewCar(int i)
{
	g_iTestTries++;
	float side = g_iTestTries < 40 ? 220.0 : 130.0; // room to drive, later at least room for the car
	float mins[3], maxs[3], at[3];
	mins[0] = mins[1] = -side;
	maxs[0] = maxs[1] = side;
	mins[2] = -25.0;
	maxs[2] = 30.0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Test_CanRide(client) || !(GetEntityFlags(client) & FL_ONGROUND))
		{
			continue;
		}
		GetClientEyePosition(client, at);
		if (!Test_FarFromCars(at))
		{
			continue;
		}
		Handle hTrace = TR_TraceHullFilterEx(at, at, mins, maxs, MASK_PLAYERSOLID, Filter_NoPlayersNor, -1);
		bool room = !TR_DidHit(hTrace);
		delete hTrace;
		if (!room)
		{
			continue;
		}
		int iVehicle = TF2_SpawnVehicle(client, i % sizeof(g_strVehicleModel));
		if (iVehicle == -1)
		{
			return -1;
		}
		for (int iSeat = 0; iSeat <= SEATS; iSeat++)
		{
			g_iVehicleData[iVehicle][iSeat] = 0;
		}
		g_iTestCar[i] = EntIndexToEntRef(iVehicle);
		g_flTestHome[i] = at;
		g_flTestAt[i] = at;
		Test_Seat(client, iVehicle, 1);
		return iVehicle;
	}
	return -1;
}

bool Test_FarFromCars(const float at[3])
{
	for (int i = 0; i < TEST_CARS; i++)
	{
		if (g_iTestCar[i] != 0 && EntRefToEntIndex(g_iTestCar[i]) > MaxClients && GetVectorDistance(at, g_flTestAt[i]) < TEST_APART)
		{
			return false;
		}
	}
	return true;
}

bool Test_CanRide(int client)
{
	return IsValidClient(client) && IsFakeClient(client) && GetClientTeam(client) >= 2 && IsPlayerAlive(client)
		&& g_iPlayerInVehicle[client][0] == 0;
}

int Test_BotOnFoot()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Test_CanRide(client))
		{
			return client;
		}
	}
	return 0;
}

/** It takes hits but loses no health, else the seats are empty most of the time. A spawn ends that by itself. */
void Test_Seat(int client, int iVehicle, int iSeat)
{
	TF2_SetClientEnterSeat(client, iVehicle, iSeat);
	SetEntProp(client, Prop_Data, "m_takedamage", 1);
	g_bTestSafe[client] = true;
}

void Test_End()
{
	for (int i = 0; i < TEST_CARS; i++)
	{
		int iVehicle = g_iTestCar[i] == 0 ? -1 : EntRefToEntIndex(g_iTestCar[i]);
		if (iVehicle > MaxClients)
		{
			AcceptEntityInput(iVehicle, "Kill");
		}
		g_iTestCar[i] = 0;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_bTestSafe[client] && IsClientInGame(client))
		{
			SetEntProp(client, Prop_Data, "m_takedamage", 2);
		}
		g_bTestSafe[client] = false;
	}
	g_flTestDriven = 0.0;
	g_iTestTries = 0;
	g_iTestKeeps = 0;
}

Action Command_TestVehicles(int args)
{
	int cars, driven, still, seated, onFoot;
	for (int i = 0; i < TEST_CARS; i++)
	{
		int iVehicle = g_iTestCar[i] == 0 ? -1 : EntRefToEntIndex(g_iTestCar[i]);
		if (iVehicle <= MaxClients)
		{
			continue;
		}
		cars++;
		int driver = GetClientOfUserId(g_iVehicleData[iVehicle][1]);
		driven += driver != 0 && g_fPlayerData[driver][0] != 0.0 ? 1 : 0;
		still += driver != 0 && g_fPlayerData[driver][0] == 0.0 ? 1 : 0;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsValidClient(client) && IsPlayerAlive(client))
		{
			seated += g_iPlayerInVehicle[client][0] != 0 ? 1 : 0;
			onFoot += g_iPlayerInVehicle[client][0] == 0 ? 1 : 0;
		}
	}
	PrintToServer("PCS adds vehicles: %d cars, %d with a driver at speed and %d with one at speed 0, %d players seated, %d alive on foot; %.0f units driven in %d s, %d looks for room",
		cars, driven, still, seated, onFoot, g_flTestDriven, g_iTestKeeps, g_iTestTries);
	return Plugin_Handled;
}
