// Part of ff2-boss-test.sp: the texts of a Market Gardener crit and a backstab, the sound of the first, and who gets them.

/** Whose text or sound this is. */
void Count(int[] seen, const int[] clients, int count)
{
	for (int i = 0; i < count; i++)
	{
		int who = GetClientUserId(clients[i]);
		if (who == g_iWho || who == g_iBoss)
		{
			seen[who == g_iWho ? 0 : 1]++;
		}
		else
		{
			g_iOthers++;
		}
	}
}

Action OnText(UserMsg id, BfRead msg, const int[] players, int count, bool reliable, bool init)
{
	msg.ReadByte();
	msg.ReadFloat();
	msg.ReadFloat();
	for (int i = 0; i < 9; i++)
	{
		msg.ReadByte(); // the effect and two colours
	}
	for (int i = 0; i < 4; i++)
	{
		msg.ReadFloat();
	}
	char text[64];
	msg.ReadString(text, sizeof(text));
	if (StrContains(text, g_iStep == Step_Kunai ? "BACKSTABBED" : "MARKET GARDENED") != -1)
	{
		bool right = count == 1 && (StrContains(text, "You have been") != 0) == (GetClientUserId(players[0]) == g_iWho);
		Count(g_iTexts, players, right ? count : 0);
		g_iOthers += right ? 0 : 1;
	}
	return Plugin_Continue;
}

Action OnSound(int clients[MAXPLAYERS], int &count, char sample[PLATFORM_MAX_PATH], int &entity, int &channel, float &volume,
	int &level, int &pitch, int &flags, char entry[PLATFORM_MAX_PATH], int &seed)
{
	if (StrContains(sample, "doubledonk", false) != -1 || StrContains(sample, "double_donk", false) != -1)
	{
		Count(g_iDonks, clients, count);
	}
	return Plugin_Continue;
}

/**
 * He hangs just above the floor in a rocket jump. The game only calls it one after a blast of his own in the air, and
 * gives the crit for nothing less. True once he is in it.
 */
bool Hang(int client)
{
	TeleportEntity(client, g_flHang, NULL_VECTOR, { 0.0, 0.0, 0.0 });
	if (!(GetEntityFlags(client) & FL_ONGROUND) && !TF2_IsPlayerInCondition(client, TFCond_BlastJumping))
	{
		SDKHooks_TakeDamage(client, client, client, 1.0, DMG_BLAST);
	}
	return TF2_IsPlayerInCondition(client, TFCond_BlastJumping);
}

/** The soldier hits the boss from behind with the Market Gardener, on the ground or in a rocket jump. */
void Garden(int boss, int client, float waited, bool air)
{
	if (!g_bAttack && g_iStab == 0)
	{
		if (waited < 1.5)
		{
			return;
		}
		g_iTexts[0] = g_iTexts[1] = g_iDonks[0] = g_iDonks[1] = g_iOthers = 0;
		g_bAir = air;
		if (!Behind(boss, client))
		{
			Check(false, "there is room behind the boss");
			Finish();
		}
		else if (air)
		{
			GetClientAbsOrigin(client, g_flHang);
			g_flHang[2] += 15.0;
			SetEntityMoveType(client, MOVETYPE_FLY);
		}
		return;
	}
	if (!Stabbed(boss, air ? "with the Market Gardener in the air" : "with the Market Gardener on the ground"))
	{
		return;
	}
	int want = air ? 1 : 0;
	Check(g_iTexts[0] == want && g_iTexts[1] == want && g_iOthers == 0, "Market Gardener %s: %d text for the soldier, %d for the boss, %d for others",
		air ? "in the air" : "on the ground", g_iTexts[0], g_iTexts[1], g_iOthers);
	Check(g_iDonks[0] == want && g_iDonks[1] == want, "Market Gardener %s: %d sound for the soldier, %d for the boss (%d damage, crit %d, jump %d)",
		air ? "in the air" : "on the ground", g_iDonks[0], g_iDonks[1], g_iStab, g_bCrit, g_bJump);
	g_iStab = 0;
	g_bAir = false;
	SetEntityMoveType(client, MOVETYPE_WALK);
	if (!air)
	{
		Go(Step_Air);
		return;
	}
	if (!Turn(TFClass_Spy, TFWeaponSlot_Melee))
	{
		Check(false, "there is a Spy");
		Finish();
		return;
	}
	Item(GetClientOfUserId(g_iWho), TFWeaponSlot_Melee, 356);
	Go(Step_Kunai);
}
