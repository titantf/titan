// titan-missions: the running side quest kinds (#865, #1084 to #1090): one
// tick and the status line of each, the markers over the objective and the
// kills that count. The kind list and the setup are in sidequest-kinds.sp.
// A tick returns 1 (won), -1 (failed, `why` says why) or 0 (still running).
// The batch 2 kinds (#1180 to #1187) answer from their own files.

/** One tick of the running kind. `status` gets the HUD's second line. */
int SideQuestKinds_Tick(bool timeUp, char[] status, int maxlen, char[] why, int whyLen)
{
	int owners;
	int enemies;
	if (g_iSqSettled != 0)
	{
		strcopy(why, whyLen, g_sSqSettledWhy);
		return g_iSqSettled;
	}
	if (SideQuestDuel_Active())
	{
		return SideQuestDuel_Tick(timeUp, status, maxlen, why, whyLen); // #1274
	}
	float at[3];
	switch (g_iSqKind)
	{
		case SQ_KIND_ESCORT:
		{
			if (!SideQuestNpc_Standing(0))
			{
				strcopy(why, whyLen, "the Civilian went down");
				return -1;
			}
			int civilian = SideQuestNpc_Get(0);
			SideQuestNpc_MarkNear(0, SQ_NEAR);
			int follow = SideQuestNpc_MarkNear(0, SQ_ESCORT_FOLLOW);
			bool atGoal = SideQuestEscort_Tick(civilian, follow, g_flSqProgress);
			FormatEx(status, maxlen, "Civilian %d/%d HP, %d%% of the way%s", SideQuestNpc_Health(0), SideQuestNpc_Most(0),
				SideQuest_Percent(g_flSqProgress, g_flSqGoal), follow > 0 ? "" : " (waiting for you)");
			SideQuestZone_Ring(false);
			if (atGoal)
			{
				return 1;
			}
		}
		case SQ_KIND_PROTECT:
		{
			int fallen;
			int standing = SideQuestNpc_CountStanding(fallen);
			if (fallen != -1)
			{
				strcopy(why, whyLen, "an Engineer went down");
				return -1;
			}
			int lowest = 0;
			for (int slot = 0; slot < g_iSqNpcCount; slot++)
			{
				SideQuestNpc_MarkNear(slot, SQ_NEAR);
				int health = SideQuestNpc_Health(slot);
				lowest = lowest == 0 || health < lowest ? health : lowest;
			}
			FormatEx(status, maxlen, "Engineers %d/%d, lowest %d/%d HP", standing, g_iSqNpcCount, lowest, SideQuestNpc_Most(0));
			if (timeUp)
			{
				return 1;
			}
		}
		case SQ_KIND_DEFEND:
		{
			SideQuestZone_Count(owners, enemies);
			g_flSqProgress = SideQuest_DefendStep(g_flSqProgress, owners, enemies, SQ_DEFEND_DRAIN, SQ_DEFEND_IDLE_DRAIN, SQ_TICK);
			SideQuestZone_Ring(enemies > 0);
			SideQuestPoint_Tick(enemies > 0 ? SideQuest_Enemy(g_iSqTeam) : 0, enemies > 0 && owners > 0);
			FormatEx(status, maxlen, "Spot %d%%%s", RoundToCeil(g_flSqProgress), owners == 0 && enemies > 0 ? ", under attack" : "");
			if (g_flSqProgress <= 0.0)
			{
				strcopy(why, whyLen, "the enemy took the spot");
				return -1;
			}
			if (timeUp)
			{
				return 1;
			}
		}
		case SQ_KIND_CAPTURE:
		{
			return SideQuestCapture_Tick(timeUp, status, maxlen, why, whyLen);
		}
		case SQ_KIND_DESTROY:
		{
			FormatEx(status, maxlen, "%d/%d %s destroyed", RoundToFloor(g_flSqProgress), RoundToFloor(g_flSqGoal), g_sSqClassPlurals[g_iSqTargetClass]);
			if (g_flSqProgress >= g_flSqGoal)
			{
				return 1;
			}
		}
		case SQ_KIND_EXTRACT:
		{
			int inside;
			int alive;
			SideQuestExtract_Count(inside, alive);
			SideQuestZone_Ring(false);
			SideQuestPoint_Tick(inside > 0 ? g_iSqTeam : 0, false);
			g_flSqProgress = float(inside);
			g_flSqGoal = float(alive);
			FormatEx(status, maxlen, "%d/%d at the extraction point", inside, alive);
			if (SideQuest_SquadExtracted(inside, alive))
			{
				return 1;
			}
		}
		case SQ_KIND_LINE:
		{
			SideQuestLine_Tick();
			g_flSqProgress = float(g_iSqLineCrossed);
			if (g_iSqLineCrossed == 0)
			{
				FormatEx(status, maxlen, "Line held, 0/%d crossed", g_iSqLineAllowed);
			}
			else
			{
				FormatEx(status, maxlen, "%d/%d crossed", g_iSqLineCrossed, g_iSqLineAllowed);
			}
			int result = SideQuest_LineResult(g_iSqLineCrossed, g_iSqLineAllowed, timeUp);
			if (result < 0)
			{
				strcopy(why, whyLen, QL_IsMvM() ? "the robots got past the line" : "the enemy got past the line");
			}
			if (result != 0)
			{
				return result;
			}
		}
		case SQ_KIND_GIANT:
		{
			int giant = g_iSqTarget;
			if (giant <= 0 || !IsClientInGame(giant))
			{
				strcopy(why, whyLen, "the giant left the game");
				return -1;
			}
			if (!IsPlayerAlive(giant))
			{
				return 1;
			}
			GetClientAbsOrigin(giant, at);
			float hatch = SideQuestMvM_HatchDistance(at);
			FormatEx(status, maxlen, "Giant %s %d/%d HP, %d%% of the way to the hatch", g_sSqClassNames[TF2_GetPlayerClass(giant)],
				SideQuestMvM_TargetHealth(), SideQuestMvM_TargetMost(), SideQuest_WayPercent(g_flSqTargetFrom, hatch, SQ_GIANT_HATCH));
			if (hatch >= 0.0 && hatch <= SQ_GIANT_HATCH)
			{
				strcopy(why, whyLen, "the giant reached the hatch");
				return -1;
			}
		}
		case SQ_KIND_MONEY:
		{
			FormatEx(status, maxlen, "Credits %d/%d picked up, %d on the ground", g_iSqPacksPicked, g_iSqPacksDropped, SideQuestMvM_PacksOnGround());
			int result = SideQuest_MoneyResult(g_iSqPacksDropped, g_iSqPacksLost, SQ_MONEY_LEAST, timeUp || g_bSqWaveOver);
			if (result == -1)
			{
				if (g_iSqPacksLost > 0)
				{
					strcopy(why, whyLen, "a credit pack expired before anyone picked it up");
				}
				else
				{
					FormatEx(why, whyLen, "only %d credit packs dropped (%d needed)", g_iSqPacksDropped, SQ_MONEY_LEAST);
				}
			}
			if (result != 0)
			{
				return result;
			}
		}
		case SQ_KIND_BUSTER:
		{
			int buster = g_iSqTarget;
			if (g_bSqTargetLethal)
			{
				return 1;
			}
			if (g_bSqTargetDetonated)
			{
				strcopy(why, whyLen, "the Sentry Buster detonated");
				return -1;
			}
			if (buster <= 0 || !IsClientInGame(buster))
			{
				strcopy(why, whyLen, "the Sentry Buster left the game");
				return -1;
			}
			if (g_bSqTargetDead || !IsPlayerAlive(buster))
			{
				return 1;
			}
			GetClientAbsOrigin(buster, at);
			float sentry = SideQuestMvM_NearestSentry(at, g_iSqTeam);
			if (sentry >= 0.0 && g_flSqTargetFrom <= 0.0)
			{
				g_flSqTargetFrom = sentry;
			}
			if (sentry >= 0.0)
			{
				// It stops about 100 units from its sentry to spin up.
				FormatEx(status, maxlen, "Sentry Buster %d/%d HP, %d%% of the way", SideQuestMvM_TargetHealth(), SideQuestMvM_TargetMost(),
					SideQuest_WayPercent(g_flSqTargetFrom, sentry, 100.0));
			}
			else
			{
				FormatEx(status, maxlen, "Sentry Buster %d/%d HP, no sentry up", SideQuestMvM_TargetHealth(), SideQuestMvM_TargetMost());
			}
		}
		case SQ_KIND_CRITS:
		{
			return SideQuestCrits_Tick(timeUp, status, maxlen, why, whyLen);
		}
		case SQ_KIND_NOUPGRADES:
		{
			return SideQuestNoUpgrades_Tick(timeUp, status, maxlen, why, whyLen);
		}
		case SQ_KIND_DEFUSE:
		{
			return SideQuestDefuse_Tick(timeUp, status, maxlen, why, whyLen);
		}
		case SQ_KIND_TANK:
		{
			return SideQuestTank_Tick(timeUp, status, maxlen, why, whyLen);
		}
		case SQ_KIND_SNIPER:
		{
			return SideQuestSniper_Tick(timeUp, status, maxlen, why, whyLen);
		}
		case SQ_KIND_SUPPLY:
		{
			return SideQuestSupply_Tick(timeUp, status, maxlen, why, whyLen);
		}
		case SQ_KIND_LASTSTAND:
		{
			return SideQuestLastStand_Tick(timeUp, status, maxlen, why, whyLen);
		}
		case SQ_KIND_FORT:
		{
			return SideQuestFort_Tick(timeUp, status, maxlen, why, whyLen);
		}
		case SQ_KIND_MEDIC:
		{
			return SideQuestMedic_Tick(timeUp, status, maxlen, why, whyLen);
		}
		case SQ_KIND_NEST:
		{
			return SideQuestNest_Tick(timeUp, status, maxlen, why, whyLen);
		}
		case SQ_KIND_HOTZONE, SQ_KIND_CRATE, SQ_KIND_GOLDRUSH, SQ_KIND_DUCKS, SQ_KIND_HEIST, SQ_KIND_CART:
		{
			return SideQuestRace_Tick(timeUp, status, maxlen, why, whyLen);
		}
		case SQ_KIND_WANTED, SQ_KIND_KING, SQ_KIND_WAGER, SQ_KIND_PUMPKIN:
		{
			return SideQuestKills_Tick(timeUp, status, maxlen, why, whyLen);
		}
	}
	if (timeUp)
	{
		strcopy(why, whyLen, "the clock ran out");
		return -1;
	}
	return 0;
}

/** Markers, refreshed every 2 s (an annotation fades on its own). */
void SideQuestKinds_Markers()
{
	if (SideQuestDuel_Active())
	{
		SideQuestDuel_Markers();
		return;
	}
	char text[48];
	float none[3];
	switch (g_iSqKind)
	{
		case SQ_KIND_ESCORT:
		{
			FormatEx(text, sizeof(text), "Civilian: %d HP", SideQuestNpc_Health(0));
			SideQuestHud_Mark(SQ_ANNOTATION_ID, SideQuestNpc_Get(0), none, text);
			SideQuestHud_Mark(SQ_ANNOTATION_ID + 3, 0, g_flSqZone, "Civilian's goal");
		}
		case SQ_KIND_PROTECT:
		{
			for (int slot = 0; slot < g_iSqNpcCount; slot++)
			{
				int bot = SideQuestNpc_Get(slot);
				if (bot > 0)
				{
					FormatEx(text, sizeof(text), "Protect: %d HP", SideQuestNpc_Health(slot));
					SideQuestHud_Mark(SQ_ANNOTATION_ID + slot, bot, none, text);
				}
			}
		}
		case SQ_KIND_DEFEND:
		{
			FormatEx(text, sizeof(text), "Defend: %d%%", RoundToCeil(g_flSqProgress));
			SideQuestHud_Mark(SQ_ANNOTATION_ID + 3, 0, g_flSqZone, text);
		}
		case SQ_KIND_CAPTURE:
		{
			SideQuestCapture_Markers();
		}
		case SQ_KIND_EXTRACT:
		{
			FormatEx(text, sizeof(text), "Extraction: %d/%d here", RoundToFloor(g_flSqProgress), RoundToFloor(g_flSqGoal));
			SideQuestHud_Mark(SQ_ANNOTATION_ID + 3, 0, g_flSqZone, text);
		}
		case SQ_KIND_LINE:
		{
			FormatEx(text, sizeof(text), "Hold the line: %d/%d crossed", g_iSqLineCrossed, g_iSqLineAllowed);
			SideQuestHud_Mark(SQ_ANNOTATION_ID + 3, 0, g_flSqZone, text);
		}
		case SQ_KIND_DESTROY, SQ_KIND_CRITS:
		{
			int enemy = SideQuest_Enemy(g_iSqTeam);
			int marked = 0;
			for (int client = 1; client <= MaxClients && marked < SQ_ANNOTATION_TARGETS; client++)
			{
				if (IsClientInGame(client) && IsPlayerAlive(client) && GetClientTeam(client) == enemy
					&& (g_iSqKind == SQ_KIND_CRITS || view_as<int>(TF2_GetPlayerClass(client)) == g_iSqTargetClass))
				{
					SideQuestHud_Mark(SQ_ANNOTATION_ID + 10 + marked, client, none, "Target");
					marked++;
				}
			}
		}
		case SQ_KIND_GIANT, SQ_KIND_BUSTER:
		{
			int health = SideQuestMvM_TargetHealth();
			if (health > 0)
			{
				FormatEx(text, sizeof(text), g_iSqKind == SQ_KIND_GIANT ? "Bounty: %d HP" : "Sentry Buster: %d HP", health);
				SideQuestHud_Mark(SQ_ANNOTATION_ID + 10, g_iSqTarget, none, text);
			}
		}
		case SQ_KIND_MONEY:
		{
			SideQuestMvM_MarkPacks();
		}
		case SQ_KIND_MEDIC:
		{
			SideQuestMedic_Markers();
		}
		case SQ_KIND_NEST:
		{
			SideQuestNest_Markers();
		}
		case SQ_KIND_HOTZONE, SQ_KIND_CRATE, SQ_KIND_GOLDRUSH, SQ_KIND_DUCKS, SQ_KIND_HEIST, SQ_KIND_CART:
		{
			SideQuestRace_Markers();
		}
		case SQ_KIND_WANTED, SQ_KIND_KING, SQ_KIND_WAGER, SQ_KIND_PUMPKIN:
		{
			SideQuestKills_Markers();
		}
		case SQ_KIND_NOUPGRADES:
		{
			// The upgrade stations get a marker, so the team knows where not to buy.
			float at[3];
			int marked = 0;
			int station = -1;
			while (marked < SQ_ANNOTATION_TARGETS && (station = FindEntityByClassname(station, "func_upgradestation")) != -1)
			{
				TitanSpots_EntCenter(station, at);
				SideQuestHud_Mark(SQ_ANNOTATION_ID + 10 + marked, 0, at, "No upgrades");
				marked++;
			}
		}
		case SQ_KIND_DEFUSE:
		{
			SideQuestDefuse_Markers();
		}
		case SQ_KIND_TANK:
		{
			SideQuestTank_Markers();
		}
		case SQ_KIND_SNIPER:
		{
			SideQuestSniper_Markers();
		}
		case SQ_KIND_SUPPLY:
		{
			SideQuestSupply_Markers();
		}
		case SQ_KIND_LASTSTAND:
		{
			SideQuestLastStand_Markers();
		}
		case SQ_KIND_FORT:
		{
			SideQuestFort_Markers();
		}
	}
}

/** A kill's owner team attacker and assister (humans) become contributors; true when either is one. */
bool SideQuestKinds_Credit(int victim, int attacker, int assister)
{
	bool counted = false;
	if (attacker > 0 && attacker <= MaxClients && attacker != victim && IsClientInGame(attacker) && GetClientTeam(attacker) == g_iSqTeam && !g_bSqBot[attacker])
	{
		g_bSqContributor[attacker] = true;
		counted = true;
	}
	if (assister > 0 && assister <= MaxClients && IsClientInGame(assister) && GetClientTeam(assister) == g_iSqTeam && !g_bSqBot[assister])
	{
		g_bSqContributor[assister] = true;
		counted = true;
	}
	return counted;
}

/**
 * player_death while a kill counting kind runs: destroy counts the target
 * class, crits every enemy (both from main, #1089); giant and buster settle on
 * the marked robot (#1086, #1088).
 */
void SideQuestKinds_OnDeath(int victim, int attacker, int assister, int deathFlags)
{
	if ((deathFlags & 32) != 0 || victim <= 0 || victim > MaxClients || !IsClientInGame(victim))
	{
		return;
	}
	switch (g_iSqKind)
	{
		case SQ_KIND_DESTROY, SQ_KIND_CRITS:
		{
			if (GetClientTeam(victim) != SideQuest_Enemy(g_iSqTeam) || g_bSqBot[victim]
				|| (g_iSqKind == SQ_KIND_DESTROY && view_as<int>(TF2_GetPlayerClass(victim)) != g_iSqTargetClass))
			{
				return;
			}
			if (SideQuestKinds_Credit(victim, attacker, assister) && g_flSqProgress < g_flSqGoal)
			{
				g_flSqProgress += 1.0;
			}
		}
		case SQ_KIND_GIANT:
		{
			if (victim == g_iSqTarget)
			{
				SideQuestKinds_Credit(victim, attacker, assister);
				SideQuestMvM_Settle(1, "the giant went down");
			}
		}
		case SQ_KIND_BUSTER:
		{
			if (victim == g_iSqTarget)
			{
				g_bSqTargetDead = true;
				if (attacker > 0 && attacker <= MaxClients && attacker != victim && IsClientInGame(attacker) && GetClientTeam(attacker) == g_iSqTeam)
				{
					g_bSqTargetLethal = true;
				}
				else if (!g_bSqTargetLethal)
				{
					g_bSqTargetDetonated = true;
				}
				SideQuestKinds_Credit(victim, attacker, assister);
			}
		}
		case SQ_KIND_DEFUSE:
		{
			SideQuestDefuse_OnDeath(victim, attacker, assister);
		}
		case SQ_KIND_TANK:
		{
			SideQuestTank_OnDeath(victim, attacker, assister);
		}
		case SQ_KIND_SNIPER:
		{
			SideQuestSniper_OnDeath(victim, attacker, assister);
		}
		case SQ_KIND_SUPPLY:
		{
			SideQuestSupply_OnDeath(victim, attacker, assister);
		}
		case SQ_KIND_LASTSTAND:
		{
			SideQuestLastStand_OnDeath(victim, attacker, assister);
		}
		case SQ_KIND_FORT:
		{
			SideQuestFort_OnDeath(victim, attacker, assister);
		}
	}
}
