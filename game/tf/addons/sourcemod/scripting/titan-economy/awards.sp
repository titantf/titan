// XP awards (legacy Client_AddXP, titan/progression/function.sp): the BASE
// amount goes to the `xp:<reason>` hot counter. The plugin only reports the
// idle detector's state, the server applies the AFK rule (AFK_RULES in
// packages/game-contract/src/domains/economy.ts): `xp:<reason>:afkVictim` for
// a kill or assist on an AFK human gives 0 XP. An AFK earner earns in full (#799).
// Boosts, level-ups and rewards are server-side; the hint panel shows a
// display estimate. The rebirth boost (career XP x the multiplier, after every
// other boost) has its own line, and the level is the shown one with its R mark
// and the season level ("(R3 · 12 · Season Lvl 7)", include/titan/level.inc).

/** XP awards sent on this map (one log line at map end, #72). */
static int g_iAwards;
static int g_iAwardsAfkEarner;
static int g_iAwardsAfkVictim;

void Awards_OnMapEnd()
{
	if (g_iAwards > 0)
	{
		LogMessage("titan-economy: %d XP awards on this map, %d to AFK players, %d for AFK victims (0 XP)",
			g_iAwards, g_iAwardsAfkEarner, g_iAwardsAfkVictim);
	}
	g_iAwards = 0;
	g_iAwardsAfkEarner = 0;
	g_iAwardsAfkVictim = 0;
}

/**
 * Award base XP to `client` for `reason` (a registered XP reason, see
 * include/titan/events/economy.inc). `client2` names the other player for the
 * hint (victim/assisted), `label` is the hint text ("Kill", "Wave Completed").
 * `afkVictim`: the kill or assist was on an AFK human (the server grants 0).
 * Returns the display estimate of the boosted amount (milli-XP).
 */
int Economy_AwardXP(int client, int client2, int baseMilli, const char[] reason, const char[] label, bool afkVictim = false)
{
	// No XP for what the server plays for an AFK player (#1417).
	if (!Economy_IsHuman(client) || baseMilli <= 0 || !g_bApi || TitanAutoplay_Is(client))
	{
		return 0;
	}
	char key[96];
	Economy_XpCounterKey(reason, key, sizeof(key), afkVictim);
	TitanAPI_AddCounter(client, key, baseMilli);
	g_iAwards++;
	if (Gamemode_IsIdle(client))
	{
		g_iAwardsAfkEarner++;
	}
	if (afkVictim)
	{
		g_iAwardsAfkVictim++;
	}

	char boosts[512];
	int bonus = Boosts_DescribeAward(client, baseMilli, boosts, sizeof(boosts), g_iDropXp[client] == 1);
	int estimate = afkVictim ? 0 : baseMilli + bonus;
	int rebirth = Economy_RebirthEstimate(estimate, g_iRebirthPct[client]);
	estimate += rebirth;
	char note[48];
	if (afkVictim)
	{
		strcopy(note, sizeof(note), " (AFK player: no XP)");
	}
	g_iRoundXpMilli[client] += estimate;
	// The same "+N" on the level HUD (a titan-hud built before TitanHud_AddLevelXp lacks it).
	if (g_bHud && estimate > 0 && GetFeatureStatus(FeatureType_Native, "TitanHud_AddLevelXp") == FeatureStatus_Available)
	{
		TitanHud_AddLevelXp(client, estimate);
	}
	if (g_bLaw && estimate >= 500)
	{
		Law_Progress(client, 0, LAW_XP, RoundFloat(float(estimate) / 1000.0));
	}
	Awards_ShowHint(client, client2, baseMilli, bonus, rebirth, estimate, note, label, boosts);
	return estimate;
}

/**
 * Legacy center panel (setting dropXp: 0 off, 1 detailed, 2 summary). `note`
 * follows the total ("" or an AFK note). `rebirth` is the rebirth boost part of
 * `estimate` (milli-XP), shown on its own line in both modes.
 */
void Awards_ShowHint(int client, int client2, int baseMilli, int bonus, int rebirth, int estimate, const char[] note, const char[] label, const char[] boosts)
{
	int mode = g_iDropXp[client];
	if (mode <= 0)
	{
		return;
	}
	char text[640], amount[24], total[24], progress[48], level[TITAN_LEVEL_TEXT];
	Display_Xp(baseMilli, amount, sizeof(amount));
	if (Economy_IsHuman(client2))
	{
		char player[MAX_NAME_LENGTH];
		Titan_CleanClientName(client2, player, sizeof(player));
		Format(text, sizeof(text), "(%s) %s +%s\n", player, label, amount);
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
	if (rebirth > 0)
	{
		// "Rebirth III (2.5X) +12", like a boost line.
		char name[TITAN_REBIRTH_NAME], multiplier[16], rebirthAmount[24];
		TitanLevel_RebirthName(g_iRebirths[client], name, sizeof(name));
		Boosts_Label(g_iRebirthPct[client], multiplier, sizeof(multiplier));
		Display_Xp(rebirth, rebirthAmount, sizeof(rebirthAmount));
		Format(text, sizeof(text), "%s%s (%s) +%s\n", text, name, multiplier, rebirthAmount);
	}
	Display_Xp(estimate, total, sizeof(total));
	Display_Progression(TitanLevel_ShownXp(g_iScore[client] + estimate / 1000, g_iSpentXp[client]), progress, sizeof(progress));
	TitanLevel_Format(g_iLevel[client], g_iRebirths[client], level, sizeof(level), _, g_iSeason[client]);
	PrintHintText(client, "%sTotal +%s XP%s %s (%s)", text, total, note, progress, level);
}
