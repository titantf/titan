// XP awards (legacy Client_AddXP, titan/progression/function.sp): the BASE
// amount goes to the `xp:<reason>` hot counter. The plugin only reports the
// idle detector's state, the server applies the AFK rules (AFK_RULES in
// packages/game-contract/src/domains/economy.ts):
// - `xp:<reason>:afk` while the earner is AFK: the server keeps 20 %;
// - `xp:<reason>:afkVictim` for a kill or assist on an AFK human: 0 XP.
// Boosts, level-ups and rewards are server-side; the hint panel shows a
// display estimate.

/**
 * Award base XP to `client` for `reason` (a registered XP reason, see
 * include/titan/events/economy.inc). `client2` names the other player for the
 * hint (victim/assisted), `label` is the hint text ("Kill", "Wave Completed").
 * `afkVictim`: the kill or assist was on an AFK human (the server grants 0).
 * Returns the display estimate of the boosted amount (milli-XP).
 */
int Economy_AwardXP(int client, int client2, int baseMilli, const char[] reason, const char[] label, bool afkVictim = false)
{
	if (!Economy_IsHuman(client) || baseMilli <= 0 || !g_bApi)
	{
		return 0;
	}
	bool idle = Gamemode_IsIdle(client);
	char key[96];
	Economy_XpCounterKey(reason, idle, key, sizeof(key), afkVictim);
	TitanAPI_AddCounter(client, key, baseMilli);

	char boosts[512];
	int bonus = Boosts_DescribeAward(client, baseMilli, boosts, sizeof(boosts), g_iDropXp[client] == 1);
	int estimate = afkVictim ? 0 : Economy_AfkEstimate(baseMilli + bonus, idle);
	char note[48];
	if (afkVictim)
	{
		strcopy(note, sizeof(note), " (AFK player: no XP)");
	}
	else if (idle)
	{
		Format(note, sizeof(note), " (-%d％ AFK)", 100 - AWARDS_AFK_KEEP_PCT);
	}
	g_iRoundXpMilli[client] += estimate;
	g_iLastXpMilli[client] += estimate;
	// The same "+N" on the level HUD (a titan-hud built before TitanHud_AddLevelXp lacks it).
	if (g_bHud && estimate > 0 && GetFeatureStatus(FeatureType_Native, "TitanHud_AddLevelXp") == FeatureStatus_Available)
	{
		TitanHud_AddLevelXp(client, estimate);
	}
	if (g_bLaw && estimate >= 500)
	{
		Law_Progress(client, 0, LAW_XP, RoundFloat(float(estimate) / 1000.0));
	}
	Awards_ShowHint(client, client2, baseMilli, bonus, estimate, note, label, boosts);
	return estimate;
}

/** Legacy center panel (setting dropXp: 0 off, 1 detailed, 2 summary). `note` follows the total ("" or an AFK note). */
void Awards_ShowHint(int client, int client2, int baseMilli, int bonus, int estimate, const char[] note, const char[] label, const char[] boosts)
{
	int mode = g_iDropXp[client];
	if (mode <= 0)
	{
		return;
	}
	char text[640], amount[24], total[24], progress[48], level[16];
	Display_Xp(baseMilli, amount, sizeof(amount));
	if (Economy_IsHuman(client2))
	{
		Format(text, sizeof(text), "(%N) %s +%s\n", client2, label, amount);
	}
	else
	{
		Format(text, sizeof(text), "%s +%s\n", label, amount);
	}
	if (mode == 1)
	{
		StrCat(text, sizeof(text), boosts);
	}
	else if (bonus > 0)
	{
		char boostAmount[24];
		Display_Xp(bonus, boostAmount, sizeof(boostAmount));
		Format(text, sizeof(text), "%sBoosts +%s\n", text, boostAmount);
	}
	Display_Xp(estimate, total, sizeof(total));
	Display_Progression(g_iScore[client] + estimate / 1000, progress, sizeof(progress));
	Titan_FormatNumber(g_iLevel[client], level, sizeof(level));
	PrintHintText(client, "%sTotal +%s XP%s %s (%s)", text, total, note, progress, level);
}
