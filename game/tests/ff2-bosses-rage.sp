// Part of ff2-bosses-test.sp (titantf/titan#3707): what a rage changes, and a second rage in the middle of the first.

/** A second rage one second into the first; the player lives through both. */
void SecondRage(int boss, int player)
{
	SetEntityHealth(player, HEALTH);
	if (!g_bSecond && Waited() > 1.0)
	{
		g_bSecond = true;
		int index = FF2_GetBossIndex(boss);
		FF2_SetBossCharge(index, 0, 100.0);
		FakeClientCommand(boss, "voicemenu 0 0");
		Check(FF2_GetBossCharge(index, 0) < 50.0, "%s: uses a second rage in the first one", g_sName);
	}
}

void Snapshot(int boss, int player)
{
	g_sRage[0] = '\0';
	g_iHurt = 0;
	for (int i = 0; i < CONDITIONS; i++)
	{
		g_bHad[0][i] = TF2_IsPlayerInCondition(boss, view_as<TFCond>(i));
		g_bHad[1][i] = TF2_IsPlayerInCondition(player, view_as<TFCond>(i));
	}
	g_iWeapon = Held(boss);
	g_iEntities = GetEntityCount();
	g_iMost = g_iEntities;
}

void Watch(int boss, int player)
{
	for (int i = 0; i < CONDITIONS; i++)
	{
		if (!g_bHad[0][i] && TF2_IsPlayerInCondition(boss, view_as<TFCond>(i)))
		{
			g_bHad[0][i] = true;
			Note("boss in condition %d", i);
		}
		if (!g_bHad[1][i] && TF2_IsPlayerInCondition(player, view_as<TFCond>(i)))
		{
			g_bHad[1][i] = true;
			Note("player in condition %d", i);
		}
	}
	int held = Held(boss);
	if (held != g_iWeapon)
	{
		g_iWeapon = held;
		Note("boss holds weapon %d", held);
	}
	int entities = GetEntityCount();
	if (entities > g_iMost)
	{
		g_iMost = entities;
	}
}

void Note(const char[] format, any ...)
{
	char text[80];
	VFormat(text, sizeof(text), format, 2);
	Format(g_sRage, sizeof(g_sRage), "%s%s%s", g_sRage, g_sRage[0] == '\0' ? "" : ", ", text);
}
