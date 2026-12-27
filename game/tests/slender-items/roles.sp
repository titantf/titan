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
	else if (StrEqual(role, "proxy"))
	{
		int boss = SF2_AddBoss(BOSS, BOSS_STAYS_AWAY, false, false);
		if (boss == -1)
		{
			Result(false, "the mode has no boss %s", BOSS);
			return;
		}
		float pos[3];
		GetClientAbsOrigin(client, pos);
		SF2_ClientForceProxy(client, SF2_BossIndexToBossID(boss), pos, -1);
		SF2_SetBossFlags(boss, SF2_GetBossFlags(boss) & ~(BOSS_PROXIES | BOSS_COPIES));
		// or the mode makes a proxy of everybody who is caught or waits, and copies of the boss that kill the people
	}
}
