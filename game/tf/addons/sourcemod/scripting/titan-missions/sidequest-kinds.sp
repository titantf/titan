// titan-missions: the side quest kinds (#865, #1084, #1085, #1086 to #1090, #1181, #1184, #941), from Renown's
// sidequest_*.inc: which kinds can start now and the setup of each.
//   escort   walk the Civilian to the marker on the enemy side
//   protect  keep the friendly Engineers alive until the clock runs out
//   defend   keep the enemy off the spot until the clock runs out
//   destroy  kill enough of the enemy team's most played class
//   capture  capture the marked control point to 100 percent (sidequest-capture-rules.sp, #1277)
//   extract  every living teammate in the extraction point at once
//   line     let fewer enemies than allowed walk over the marked line
//   crits    kill enough enemies inside a crit window (sidequest-crits.sp)
//   noupgrades  win the next MvM wave without buying (sidequest-noupgrades.sp)
//   giant    MvM: kill the marked giant robot before it reaches the hatch
//   money    MvM: pick up every credit pack the robots drop before it expires
//   buster   MvM: kill the Sentry Buster before it detonates
//   medic    revive the downed Medic and keep it alive (sidequest-medic.sp, #1184)
//   nest     MvM: destroy the robot Engineer's hidden teleporter nest (sidequest-nest.sp, #1181)
//   hotzone  RED and BLU race: hold the hot zone longest (sidequest-hotzone.sp)
//   crate    RED and BLU race: first to hold the crate alone 20 s (sidequest-crate.sp)
//   wanted   RED and BLU race: kill the WANTED top fragger, or keep yours alive (sidequest-wanted.sp)
//   king     RED and BLU race: kill the other team's King first (sidequest-king.sp)
//   wager    RED and BLU race: more kills of Merasmus' called type (sidequest-wager.sp)
//   pumpkin  RED and BLU race: more kills by pumpkin bombs (sidequest-pumpkin.sp)
//   goldrush RED and BLU race: grab more Australium bars (sidequest-goldrush.sp)
//   ducks    RED and BLU race: catch more bonus ducks (sidequest-ducks.sp)
//   heist    RED and BLU race: bring the briefcase to the own spawn exit (sidequest-heist.sp)
//   cart     RED and BLU race: push the cart to the own goal (sidequest-cart.sp)
// Batch 2 of Renown's side objectives (renowntf/renown#281), one file each:
//   defuse     hold the zone until the bomb is defused (sidequest-defuse.sp, #1180)
//   tank       MvM: destroy the rogue Tank before the cache (sidequest-tank.sp, #1182)
//   sniper     MvM: kill the elite Sniper on high ground (sidequest-sniper.sp, #1183)
//   supply     carry the briefcase to the drop zone (sidequest-supply.sp, #1185)
//   laststand  keep the marked teammate alive (sidequest-laststand.sp, #1187)
//   fort       from setup: keep the fort standing (sidequest-fort.sp, #1290)
// The giant, money and buster kinds live on in sidequest-mvm.sp (robots,
// packs, waves). The tick, markers and kill counting of each kind are in
// sidequest-kinds-tick.sp.

/** Free player slots for `count` more fake clients (one is kept for a joining human). */
static bool SideQuestKinds_HasSlots(int count)
{
	return GetClientCount(false) + count < MaxClients;
}

static int SideQuestKinds_Health(int base, int perHuman, int most)
{
	int health = base + perHuman * SideQuest_CountTeam(g_iSqTeam);
	return health > most ? most : health;
}

/** Which kinds could start now (one bit a kind), before looking for spots. */
int SideQuestKinds_Feasible()
{
	int bits = (1 << SQ_KIND_DEFEND) | (1 << SQ_KIND_CAPTURE) | (1 << SQ_KIND_EXTRACT);
	if (g_bSqCivilianReady && SideQuestKinds_HasSlots(1))
	{
		bits |= 1 << SQ_KIND_ESCORT;
	}
	if (SideQuestKinds_HasSlots(SQ_MAX_NPCS))
	{
		bits |= 1 << SQ_KIND_PROTECT;
	}
	if (SideQuestKinds_TargetClass() != 0)
	{
		bits |= (1 << SQ_KIND_DESTROY) | (1 << SQ_KIND_LINE) | (1 << SQ_KIND_CRITS);
	}
	if (SideQuestNoUpgrades_CanStart())
	{
		bits |= 1 << SQ_KIND_NOUPGRADES;
	}
	if (QL_IsMvM())
	{
		if (SideQuestMvM_WaveRunning())
		{
			bits |= (1 << SQ_KIND_GIANT) | (1 << SQ_KIND_MONEY);
		}
		if (SideQuestMvM_FindBuster(view_as<int>(TFTeam_Red)) != 0)
		{
			bits |= 1 << SQ_KIND_BUSTER;
		}
	}
	if (SideQuestDefuse_CanStart())
	{
		bits |= 1 << SQ_KIND_DEFUSE;
	}
	if (SideQuestTank_CanStart())
	{
		bits |= 1 << SQ_KIND_TANK;
	}
	if (SideQuestSniper_CanStart())
	{
		bits |= 1 << SQ_KIND_SNIPER;
	}
	if (SideQuestSupply_CanStart())
	{
		bits |= 1 << SQ_KIND_SUPPLY;
	}
	if (SideQuestLastStand_CanStart())
	{
		bits |= 1 << SQ_KIND_LASTSTAND;
	}
	if (SideQuestFort_CanStart())
	{
		bits |= 1 << SQ_KIND_FORT;
	}
	if (SideQuestMedic_CanStart())
	{
		bits |= 1 << SQ_KIND_MEDIC;
	}
	if (SideQuestNest_CanStart())
	{
		bits |= 1 << SQ_KIND_NEST;
	}
	return bits | SideQuestRace_Feasible() | SideQuestKills_Feasible();
}

/** The enemy team's most played class (robots and bots count), 0 without enemies. */
int SideQuestKinds_TargetClass()
{
	int counts[10];
	int enemy = SideQuest_Enemy(g_iSqTeam);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && !g_bSqBot[client] && GetClientTeam(client) == enemy)
		{
			int cls = view_as<int>(TF2_GetPlayerClass(client));
			if (cls > 0 && cls < 10)
			{
				counts[cls]++;
			}
		}
	}
	return SideQuest_MostCommonClass(counts);
}

/** Sets up `g_iSqKind` for `g_iSqTeam`. False (and `why`) when this map or server cannot host it now. */
bool SideQuestKinds_Setup(char[] why, int maxlen)
{
	float spot[3];
	g_flSqProgress = 0.0;
	if (SideQuest_MvMOnly(g_iSqKind) && !QL_IsMvM())
	{
		strcopy(why, maxlen, "MvM only: this kind needs the robots and waves of Mann vs. Machine");
		return false;
	}
	if (SideQuestDuel_Active())
	{
		return SideQuestDuel_Setup(why, maxlen); // #1274: a RED and BLU race
	}
	switch (g_iSqKind)
	{
		case SQ_KIND_ESCORT:
		{
			if (!g_bSqCivilianReady)
			{
				strcopy(why, maxlen, "no Civilian model on this server (titan_sidequests_civilian_model)");
				return false;
			}
			if (!SideQuestKinds_HasSlots(1))
			{
				strcopy(why, maxlen, "the server is full");
				return false;
			}
			float goal[3];
			if (!SideQuestZone_FindSafeRoute(spot, goal, 1200.0))
			{
				strcopy(why, maxlen, "no start spot out of the enemy's reach and sight (#1091)");
				return false;
			}
			if (!SideQuestEscort_BuildPath(spot, goal))
			{
				strcopy(why, maxlen, "no walkable route on this map's nav mesh");
				return false;
			}
			SideQuestZone_Set(goal);
			if (SideQuestNpc_Spawn("Civilian", spot, SideQuestKinds_Health(300, 75, 1500), true) == -1)
			{
				strcopy(why, maxlen, "the Civilian could not join");
				return false;
			}
			g_flSqGoal = g_flSqPathLength;
			strcopy(g_sSqGoal, sizeof(g_sSqGoal), "Walk the Civilian to the marker and keep it alive");
		}
		case SQ_KIND_PROTECT:
		{
			int count = SideQuest_CountPlaying() >= 12 ? 3 : 2;
			if (!SideQuestKinds_HasSlots(count))
			{
				strcopy(why, maxlen, "the server is full");
				return false;
			}
			if (!SideQuestZone_FindSafe(spot, 1))
			{
				strcopy(why, maxlen, "no free spot out of the enemy's reach and sight (#1091)");
				return false;
			}
			SideQuestZone_Set(spot);
			int health = SideQuestKinds_Health(400, 50, 1200);
			for (int i = 0; i < count; i++)
			{
				float at[3];
				at[0] = spot[0] + (i == 1 ? 56.0 : (i == 2 ? -56.0 : 0.0));
				at[1] = spot[1] + (i == 0 ? 56.0 : -40.0);
				at[2] = spot[2] + 8.0;
				if (SideQuestNpc_Spawn(g_sSqNpcNames[i], at, health, false) == -1)
				{
					strcopy(why, maxlen, "the Engineers could not join");
					return false;
				}
			}
			g_flSqGoal = float(count);
			FormatEx(g_sSqGoal, sizeof(g_sSqGoal), "Keep all %d Engineers alive until the clock runs out", count);
		}
		case SQ_KIND_DEFEND, SQ_KIND_CAPTURE:
		{
			if (!SideQuestZone_Find(spot, 0))
			{
				strcopy(why, maxlen, "no free spot on this map");
				return false;
			}
			SideQuestZone_Set(spot);
			if (g_iSqKind == SQ_KIND_DEFEND)
			{
				g_flSqGoal = 100.0;
				g_flSqProgress = 100.0;
				strcopy(g_sSqGoal, sizeof(g_sSqGoal), "Keep the enemy off the marked spot until the clock runs out");
			}
			else
			{
				// Percent, as on a TF2 control point: one capper takes
				// SQ_CAPTURE_HOLD seconds, more capture faster (#1277).
				g_flSqGoal = 100.0;
				strcopy(g_sSqGoal, sizeof(g_sSqGoal), "Capture the marked control point: stand on it, more teammates capture faster");
			}
		}
		case SQ_KIND_EXTRACT:
		{
			if (!SideQuestExtract_FindTrip(spot))
			{
				strcopy(why, maxlen, "no free spot on this map");
				return false;
			}
			SideQuestZone_Set(spot);
			strcopy(g_sSqGoal, sizeof(g_sSqGoal), "Get every living teammate into the extraction point at once");
		}
		case SQ_KIND_LINE:
		{
			if (SideQuestKinds_TargetClass() == 0)
			{
				strcopy(why, maxlen, "the enemy team is empty");
				return false;
			}
			if (!SideQuestLine_Setup())
			{
				strcopy(why, maxlen, "no route for a line on this map's nav mesh");
				return false;
			}
			g_flSqGoal = float(g_iSqLineAllowed);
			char who[16];
			strcopy(who, sizeof(who), QL_IsMvM() ? "robot" : "enemy");
			if (g_iSqLineAllowed == 1)
			{
				FormatEx(g_sSqGoal, sizeof(g_sSqGoal), "Let no %s past the marked line", who);
			}
			else
			{
				FormatEx(g_sSqGoal, sizeof(g_sSqGoal), "Let fewer than %d %s crossings past the marked line", g_iSqLineAllowed, who);
			}
		}
		case SQ_KIND_CRITS:
		{
			return SideQuestCrits_Setup(why, maxlen);
		}
		case SQ_KIND_NOUPGRADES:
		{
			return SideQuestNoUpgrades_Setup(why, maxlen);
		}
		case SQ_KIND_DESTROY:
		{
			g_iSqTargetClass = SideQuestKinds_TargetClass();
			if (g_iSqTargetClass == 0)
			{
				strcopy(why, maxlen, "the enemy team is empty");
				return false;
			}
			int count = SideQuest_ScaledCount(4, 1, SideQuest_CountTeam(g_iSqTeam), 20);
			g_flSqGoal = float(count);
			FormatEx(g_sSqGoal, sizeof(g_sSqGoal), "Destroy %d enemy %s", count, count == 1 ? g_sSqClassNames[g_iSqTargetClass] : g_sSqClassPlurals[g_iSqTargetClass]);
		}
		case SQ_KIND_DEFUSE:
		{
			return SideQuestDefuse_Setup(why, maxlen);
		}
		case SQ_KIND_TANK:
		{
			return SideQuestTank_Setup(why, maxlen);
		}
		case SQ_KIND_SNIPER:
		{
			return SideQuestSniper_Setup(why, maxlen);
		}
		case SQ_KIND_SUPPLY:
		{
			return SideQuestSupply_Setup(why, maxlen);
		}
		case SQ_KIND_LASTSTAND:
		{
			return SideQuestLastStand_Setup(why, maxlen);
		}
		case SQ_KIND_FORT:
		{
			return SideQuestFort_Setup(why, maxlen);
		}
		case SQ_KIND_GIANT:
		{
			if (!SideQuestMvM_WaveRunning())
			{
				strcopy(why, maxlen, "no wave is running");
				return false;
			}
			if (!SideQuestMvM_HasHatch())
			{
				strcopy(why, maxlen, "no bomb hatch on this map");
				return false;
			}
			int giant = g_iSqPick > 0 && SideQuestMvM_IsGiant(g_iSqPick, g_iSqTeam) ? g_iSqPick : SideQuestMvM_FindGiant(g_iSqTeam);
			if (giant == 0)
			{
				if (g_iSqPick == 0)
				{
					SideQuestMvM_WaitForGiant(g_iSqTeam);
					strcopy(why, maxlen, "no giant robot alive; waiting up to 30 s for the next one");
				}
				else
				{
					strcopy(why, maxlen, "the giant robot is gone");
				}
				return false;
			}
			GetClientAbsOrigin(giant, spot);
			SideQuestMvM_Mark(giant, SideQuestMvM_HatchDistance(spot));
			g_flSqGoal = 1.0;
			int cls = view_as<int>(TF2_GetPlayerClass(giant));
			FormatEx(g_sSqGoal, sizeof(g_sSqGoal), "Kill the marked Giant %s before it reaches the hatch",
				cls > 0 && cls < 10 ? g_sSqClassNames[cls] : "robot");
		}
		case SQ_KIND_MONEY:
		{
			if (!SideQuestMvM_WaveRunning())
			{
				strcopy(why, maxlen, "no wave is running");
				return false;
			}
			g_flSqGoal = float(SQ_MONEY_LEAST);
			strcopy(g_sSqGoal, sizeof(g_sSqGoal), "Pick up every credit pack the robots drop before it expires");
		}
		case SQ_KIND_BUSTER:
		{
			int buster = g_iSqPick > 0 && SideQuestMvM_IsBuster(g_iSqPick, g_iSqTeam) ? g_iSqPick : SideQuestMvM_FindBuster(g_iSqTeam);
			if (buster == 0)
			{
				strcopy(why, maxlen, "no Sentry Buster alive");
				return false;
			}
			GetClientAbsOrigin(buster, spot);
			float from = SideQuestMvM_NearestSentry(spot, g_iSqTeam);
			SideQuestMvM_Mark(buster, from > 0.0 ? from : 0.0);
			g_flSqGoal = 1.0;
			strcopy(g_sSqGoal, sizeof(g_sSqGoal), "Kill the Sentry Buster before it detonates");
		}
		case SQ_KIND_MEDIC:
		{
			return SideQuestMedic_Setup(why, maxlen);
		}
		case SQ_KIND_NEST:
		{
			return SideQuestNest_Setup(why, maxlen);
		}
		case SQ_KIND_HOTZONE, SQ_KIND_CRATE, SQ_KIND_GOLDRUSH, SQ_KIND_DUCKS, SQ_KIND_HEIST, SQ_KIND_CART:
		{
			return SideQuestRace_Setup(why, maxlen);
		}
		case SQ_KIND_WANTED, SQ_KIND_KING, SQ_KIND_WAGER, SQ_KIND_PUMPKIN:
		{
			return SideQuestKills_Setup(why, maxlen);
		}
		default:
		{
			strcopy(why, maxlen, "this kind is not on this server yet");
			return false;
		}
	}
	return true;
}

/** Plugin start of the medic, nest (#1184, #1181) and batch 2 kinds (#1180 to #1187): their convars and hooks. */
void SideQuestKinds_Init()
{
	SideQuestPoint_Init();
	SideQuestMedic_Init();
	SideQuestNest_Init();
	SideQuestDefuse_Init();
	SideQuestTank_Init();
	SideQuestSniper_Init();
	SideQuestSupply_Init();
	SideQuestLastStand_Init();
	SideQuestFort_Init();
}

/** Map start of the batch 2 kinds: precache and forget the last map's entities. */
void SideQuestKinds_OnMapStart()
{
	SideQuestPoint_OnMapStart();
	SideQuestDefuse_OnMapStart();
	SideQuestTank_OnMapStart();
	SideQuestSniper_OnMapStart();
	SideQuestSupply_OnMapStart();
	SideQuestLastStand_OnMapStart();
	SideQuestFort_OnMapStart();
}

/** The quest ended or its setup failed: the zone's look, the races, medic, nest and each batch 2 kind remove what they made (each returns at once when it made nothing). */
void SideQuestKinds_End()
{
	SideQuestDuel_End();
	SideQuestLook_End();
	SideQuestPoint_End();
	SideQuestRace_End();
	SideQuestMedic_End();
	SideQuestNest_End();
	SideQuestDefuse_End();
	SideQuestTank_End();
	SideQuestSniper_End();
	SideQuestSupply_End();
	SideQuestLastStand_End();
	SideQuestFort_End();
}
