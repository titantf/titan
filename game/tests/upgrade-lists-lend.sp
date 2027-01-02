// Of upgrade-lists-test.sp (titantf/titan#7016): a weapon of the Soldier's Titan loadout is dropped, and a second
// Soldier, "Test Mate", borrows it. With the real titan-robotweapons (upgrade-lists-weapons.sh). After every step there
// is exactly one of it: on the Soldier, on the Mate, on the ground or in the inventory. The Soldier has it back with
// !dropweapon, at their next life, when the Mate dies and when the Mate leaves.

int g_iMate;
int g_iLendSecond;

static bool Lend_Has(int client)
{
	int weapon = Here(client) ? GetPlayerWeaponSlot(client, 0) : -1;
	return weapon != -1 && !Two_IsOwn(weapon) && Two_Item(weapon) == 205;
}

/** Weapons of titan-robotweapons on the ground. */
static int Lend_Ground()
{
	int count = 0, prop = -1;
	char name[64];
	while ((prop = FindEntityByClassname(prop, "prop_dynamic*")) != -1)
	{
		GetEntPropString(prop, Prop_Data, "m_iName", name, sizeof(name));
		count += strncmp(name, "titan_robot_weapon_", 19) == 0 ? 1 : 0;
	}
	return count;
}

static void Lend_Is(bool soldier, bool mate, int ground, const char[] when)
{
	bool has = Lend_Has(g_iSoldier), borrows = Lend_Has(g_iMate);
	int lies = Lend_Ground();
	Check(has == soldier && borrows == mate && lies == ground, "lending, %s: owner %s, mate %s, %d on the ground (owner %s, mate %s, %d)",
		when, has ? "has it" : "no", borrows ? "has it" : "no", lies, soldier ? "has it" : "no", mate ? "has it" : "no", ground);
}

/** TF2's own drop key, with the weapon in their hands. */
static void Lend_Drop(int client)
{
	int weapon = Here(client) ? GetPlayerWeaponSlot(client, 0) : -1;
	if (weapon != -1)
	{
		SetEntPropEnt(client, Prop_Send, "m_hActiveWeapon", weapon);
		FakeClientCommand(client, "dropitem");
	}
}

/** The Mate stands at it and presses the pickup key. */
static void Lend_PickUp()
{
	if (Here(g_iMate) && Here(g_iSoldier))
	{
		float origin[3];
		GetClientAbsOrigin(g_iSoldier, origin);
		TeleportEntity(g_iMate, origin, NULL_VECTOR, NULL_VECTOR);
		Two_Do("test_robot_pickup %d", g_iMate);
	}
}

void Lend_Start()
{
	g_iLendSecond = 0;
	g_iMate = CreateFakeClient("Test Mate");
	LogMessage("UPTEST lending starts");
}

/** Every second. True when it is over. */
bool Lend_Tick()
{
	Human(g_iMate);
	Keep(g_iMate);
	switch (g_iLendSecond++)
	{
		case 2: Join(g_iMate, TFClass_Soldier);
		case 4:
		{
			Check(Here(g_iMate) && Here(g_iSoldier), "the Soldier and the Mate are alive for the lending");
			Two_Do("test_robot_loadout %d \"%s\"", g_iSoldier, TWO_LOADOUT);
			TF2_RegeneratePlayer(g_iSoldier);
			Lend_Is(true, false, 0, "from the loadout");
			Lend_Drop(g_iSoldier);
		}
		case 5:
		{
			Lend_Is(false, false, 1, "dropped");
			TF2_RegeneratePlayer(g_iSoldier); // as an upgrade does: no second one
			Lend_Is(false, false, 1, "dropped, after a resupply");
			Lend_PickUp();
		}
		case 6:
		{
			Lend_Is(false, true, 0, "borrowed");
			TF2_RegeneratePlayer(g_iSoldier);
			TF2_RegeneratePlayer(g_iMate);
			Lend_Is(false, true, 0, "borrowed, after resupplies of both");
			FakeClientCommand(g_iSoldier, "sm_dropweapon");
		}
		case 7:
		{
			Lend_Is(true, false, 0, "taken back with !dropweapon");
			Lend_Drop(g_iSoldier);
		}
		case 8: Lend_PickUp();
		case 9:
		{
			Lend_Is(false, true, 0, "borrowed again");
			Lend_Drop(g_iMate);
		}
		case 10:
		{
			Lend_Is(false, false, 1, "dropped by the mate");
			ForcePlayerSuicide(g_iSoldier);
		}
		case 11: TF2_RespawnPlayer(g_iSoldier);
		case 12:
		{
			Lend_Is(true, false, 0, "the owner's next life brings it");
			Lend_Drop(g_iSoldier);
		}
		case 13: Lend_PickUp();
		case 14:
		{
			Lend_Is(false, true, 0, "borrowed a third time");
			ForcePlayerSuicide(g_iMate);
		}
		case 15:
		{
			TF2_RespawnPlayer(g_iMate);
			TF2_RegeneratePlayer(g_iSoldier);
		}
		case 16:
		{
			Lend_Is(true, false, 0, "the mate died");
			Lend_Drop(g_iSoldier);
		}
		case 17: Lend_PickUp();
		case 18:
		{
			Lend_Is(false, true, 0, "borrowed a fourth time");
			KickClient(g_iMate);
		}
		case 19:
		{
			g_iMate = 0;
			TF2_RegeneratePlayer(g_iSoldier);
			Lend_Is(true, false, 0, "the mate left");
			Two_Do("test_robot_none %d", g_iSoldier);
			Two_Do("test_robot_loadout %d \"%s\"", g_iSoldier, TWO_NO_LOADOUT);
			Two_Check();
			LogMessage("UPTEST lending ends");
			return true;
		}
	}
	return false;
}
