// slender-items-test.sp: the roles of a round, by the mode's own commands and natives.

void Role(int client, const char[] role)
{
	int userid = GetClientUserId(client);
	bool ghost = SF2_IsClientInGhostMode(client);
	if (StrEqual(role, "in"))
	{
		ServerCommand("sm_sf2_setplaystate #%d 1", userid);
	}
	else if (StrEqual(role, "ghost") ? !ghost : StrEqual(role, "pool") && ghost)
	{
		FakeClientCommand(client, "sm_slghost"); // on and off
	}
	else if (StrEqual(role, "pool"))
	{
		ServerCommand("sm_sf2_setplaystate #%d 0", userid);
	}
	else if (StrEqual(role, "escape"))
	{
		ServerCommand("sm_sf2_force_escape #%d", userid);
	}
	else if (StrEqual(role, "away"))
	{
		if (!SF2_IsClientEliminated(client))
		{
			ChangeClientTeam(client, 1); // as titan-players does with somebody of the round who is AFK
		}
	}
	else if (StrEqual(role, "deathcam"))
	{
		int boss = AddBoss(BOSS_CAMERA);
		if (boss == -1)
		{
			return;
		}
		KeepAlone(boss);
		float at[3];
		GetClientAbsOrigin(client, at);
		at[0] += 60.0;
		SF2_ClientStartDeathCam(client, boss, at, false);
		Result(SF2_IsClientInDeathCam(client), "%N is in the death cam", client);
	}
	else if (StrEqual(role, "proxy"))
	{
		int boss = AddBoss(BOSS);
		if (boss == -1)
		{
			return;
		}
		float pos[3];
		GetClientAbsOrigin(client, pos);
		SF2_ClientForceProxy(client, SF2_BossIndexToBossID(boss), pos, -1);
		KeepAlone(boss); // after it: the mode makes no proxy for a boss without that flag
	}
}

/** A boss that never comes out, or -1. */
static int AddBoss(const char[] profile)
{
	int boss = SF2_AddBoss(profile, BOSS_STAYS_AWAY, false, false);
	if (boss == -1)
	{
		Result(false, "the mode has no boss %s", profile);
		return -1;
	}
	return boss;
}

/** Or the mode makes a proxy of everybody who is caught or waits, and copies of the boss that kill the people. */
static void KeepAlone(int boss)
{
	SF2_SetBossFlags(boss, SF2_GetBossFlags(boss) & ~(BOSS_PROXIES | BOSS_COPIES));
}
