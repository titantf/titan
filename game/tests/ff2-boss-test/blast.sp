// Part of ff2-boss-test.sp: an airblast gives the boss rage, and his own hits are no random crits.

#define RAGE_FROM 40.0 // a boss of a bot uses his rage as soon as it is full
#define SURE      1000.0 // times the chance of a random crit

int g_iBlast;  // which flamethrower it is
bool g_bBlown; // it hit him
float g_flStood[3]; // where he was before it

void OnBlast(Event event, const char[] name, bool dontBroadcast)
{
	if (g_bAttack && g_iStep == Step_Blast && event.GetInt("weaponid") == 0 && event.GetInt("ownerid") == g_iBoss)
	{
		g_bBlown = true;
		g_bAttack = false;
	}
}

/** The Pyro airblasts the boss, with the Flame Thrower and with the Backburner. */
void Blast(int boss, int client, float waited)
{
	static const int items[] = { 21, 40 };
	int index = FF2_GetBossIndex(boss);
	if (!g_bAttack && !g_bBlown)
	{
		if (waited < 1.5)
		{
			return;
		}
		Item(client, TFWeaponSlot_Primary, items[g_iBlast]);
		FF2_SetBossCharge(index, 0, RAGE_FROM);
		GetClientAbsOrigin(boss, g_flStood);
		if (!Behind(boss, client))
		{
			Check(false, "there is room behind the boss for the Pyro");
			Finish();
		}
		return;
	}
	if (!g_bBlown)
	{
		if (waited > STAB_WAIT)
		{
			Check(false, "the airblast with item %d hits the boss (in the hand %d)", items[g_iBlast], Holds(client));
			Finish();
		}
		return;
	}
	g_bBlown = false;
	TeleportEntity(boss, g_flStood, NULL_VECTOR, { 0.0, 0.0, 0.0 }); // it can push him to a place without room behind him
	float rage = FF2_GetBossCharge(index, 0) - RAGE_FROM;
	Check(rage > 11.9 && rage < 12.1, "an airblast with item %d gives the boss 12%% rage (%.1f)", items[g_iBlast], rage);
	if (++g_iBlast < sizeof(items))
	{
		Go(Step_Blast);
		return;
	}
	g_iSlot = TFWeaponSlot_Melee;
	Go(Step_Crit);
}

/**
 * One hit with a melee weapon whose every hit is a random crit. First the Pyro's on the boss, which shows that this works
 * here. Then the two change places: g_iBoss is the Pyro and g_iWho the boss, whose hit has to be none.
 */
void Swing(int victim, int client, float waited)
{
	bool boss = g_iStep == Step_NoCrit;
	if (!g_bAttack && g_iStab == 0)
	{
		if (waited < 1.5)
		{
			return;
		}
		TF2Attrib_SetByName(GetPlayerWeaponSlot(client, TFWeaponSlot_Melee), "crit mod disabled", SURE);
		if (boss)
		{
			SetEntityHealth(victim, 2000);
		}
		if (!Behind(victim, client))
		{
			Check(false, "there is room for a hit %s", boss ? "of the boss" : "of the Pyro");
			Finish();
		}
		return;
	}
	if (!Stabbed(victim, boss ? "of the boss" : "of the Pyro"))
	{
		return;
	}
	if (boss)
	{
		Check(!g_bCrit, "the boss's hit is no random crit (%d damage)", g_iStab);
		Finish();
		return;
	}
	Check(g_bCrit, "the same chance gives a player a random crit (%d damage)", g_iStab);
	g_iStab = 0;
	int who = g_iWho;
	g_iWho = g_iBoss;
	g_iBoss = who;
	Go(Step_NoCrit);
}
