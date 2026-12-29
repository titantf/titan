// titan-missions: side quest state and server settings (#865, #670). One
// side quest runs at a time, owned by one team; the other team is the enemy.
// A race (#941, sidequest-race.sp) is given to RED and BLU at once instead;
// on PvP every one-team kind runs as such a race too (#1274, sidequest-duel.sp).
// docs/game/SIDEQUESTS.md has the rules, the settings and the staff command.

#define SQ_TICK 0.5
#define SQ_MAX_NPCS 3
#define SQ_RUN_KEY_LEN 40
#define SQ_GOAL_LEN 96

#define SQ_ZONE_RADIUS 250.0
#define SQ_ZONE_HEIGHT 120.0
#define SQ_CAPTURE_HOLD 25.0
#define SQ_DEFEND_DRAIN 4.0
#define SQ_DEFEND_IDLE_DRAIN 0.5
#define SQ_NEAR 600.0          // an owner this close to the Civilian or an Engineer helps
#define SQ_ESCORT_FOLLOW 350.0 // the Civilian walks only with an owner this close

#define SQ_SOUND_START "player/cyoa_pda_beep8.wav"
#define SQ_SOUND_WIN "mvm/mvm_bought_upgrade.wav"
#define SQ_SOUND_FAIL "ui/notification_alert.wav"
#define SQ_SOUND_LOW "ui/system_message_alert.wav"

// The running side quest (g_iSqKind != SQ_KIND_NONE).
int g_iSqKind = SQ_KIND_NONE;
int g_iSqLastKind = SQ_KIND_NONE;
int g_iSqTeam;                    // owner team index (2 RED, 3 BLU)
int g_iSqLastTeam;
int g_iSqStartedAt;               // unix seconds
float g_flSqEndsAt;               // engine time the clock runs out
int g_iSqSeconds;                 // clock length
char g_sSqRunKey[SQ_RUN_KEY_LEN];
char g_sSqGoal[SQ_GOAL_LEN];      // "Keep both Engineers alive", chat, HUD and the website
float g_flSqProgress;             // hold seconds, spot health, kills or path done
float g_flSqGoal;                 // what the progress must reach (or start from)
int g_iSqTargetClass;             // destroy: TFClassType
int g_iSqCritCond;                // crits: SQ_CRITS_FULL or SQ_CRITS_MINI
bool g_bSqCritGiven[MAXPLAYERS + 1]; // crits: the boost is ours to take back
int g_iSqWave;                    // noupgrades: the wave it runs for
bool g_bSqRace;                   // RED and BLU race for it; g_iSqTeam is the winner once known
float g_flSqRaceScore[4];         // race: each team's score (index 2 RED, 3 BLU)
bool g_bSqCoop;                   // a boss quest on PvP (#1274) or Titan.TF says (#1245): both teams help and every helper is paid
bool g_bSqForcedTeam;             // sm_forcecontract named a team: the next start is not a race (#1274)
bool g_bSqBarWarned;              // the boss bar's low warning came
bool g_bSqContributor[MAXPLAYERS + 1];
bool g_bSqBot[MAXPLAYERS + 1];    // our fake clients (Engineers, the Civilian)
float g_flSqNextDraw;             // engine time of the next random draw
float g_flSqNextLabel;            // engine time of the next marker refresh
Handle g_hSqTimer;

ConVar g_cvSqEnabled;
ConVar g_cvSqRandom;
ConVar g_cvSqInterval;
ConVar g_cvSqChance;
ConVar g_cvSqMinPlayers;
ConVar g_cvSqWeights;
ConVar g_cvSqBlocked;
ConVar g_cvSqSeconds;
ConVar g_cvSqCivilianModel;
ConVar g_cvSqKindSeconds[SQ_KIND_COUNT]; // 0: titan_sidequests_seconds
ConVar g_cvSqLineCrossings;
ConVar g_cvSqCritsCond;

void SideQuest_InitState()
{
	g_cvSqEnabled = CreateConVar("titan_sidequests", "1", "Team contracts on this server (0 turns the draws and sm_forcecontract off).", _, true, 0.0, true, 1.0);
	g_cvSqRandom = CreateConVar("titan_sidequests_random", "1", "Start team contracts, goal contracts too, at random during a match (1 on, 0 only by staff command).", _, true, 0.0, true, 1.0);
	g_cvSqInterval = CreateConVar("titan_sidequests_interval", "600", "Seconds between two random team contract draws, and from the end of one to the next draw.", _, true, 60.0);
	g_cvSqChance = CreateConVar("titan_sidequests_chance", "50", "Percent chance that a random draw starts a team contract.", _, true, 0.0, true, 100.0);
	g_cvSqMinPlayers = CreateConVar("titan_sidequests_min_players", "2", "Humans on RED or BLU needed for a random team contract.", _, true, 1.0);
	g_cvSqWeights = CreateConVar("titan_sidequests_weights", "", "How often the random draws pick each team contract kind: kind=weight, comma-separated, such as quiz=200,math=0. 0 turns the kind off; a kind not named keeps its default (100, the quick kinds 25, crits 0).");
	g_cvSqBlocked = CreateConVar("titan_sidequests_blocked", "deathrun,dr_,vsh_,saxton,ff2,freak,ph_,prop hunt,jb_,jail,slender,zombie,zf_,ze_,zs_,ware,mge,jump,rj_,surf,trade_,tfdb_,dodgeball,idle_,arena_,dm_,jump_,surf_,bhop_,slide,racing,hangout,boss fight,minigame,gun game,bowling,smash,the hidden,the hunted", "Game modes (part of the mode name) and map prefixes (ending in _) where team contracts never run.");
	g_cvSqSeconds = CreateConVar("titan_sidequests_seconds", "240", "Seconds on a team contract's clock (a kind's own titan_sidequests_<kind>_seconds wins).", _, true, 30.0, true, 1800.0);
	g_cvSqCivilianModel = CreateConVar("titan_sidequests_civilian_model", "models/player/civilian/civilian_engineer.mdl", "Model of the escorted Civilian. Without this file on the server the escort quest does not run.");
	// One clock a kind (#1084); 0 uses the global one. The reward is the server's, by difficulty (#1251).
	g_cvSqKindSeconds[SQ_KIND_ESCORT] = CreateConVar("titan_sidequests_escort_seconds", "0", "Seconds on the escort team contract's clock (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_PROTECT] = CreateConVar("titan_sidequests_protect_seconds", "0", "Seconds on the protect team contract's clock (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_DEFEND] = CreateConVar("titan_sidequests_defend_seconds", "0", "Seconds on the defend team contract's clock (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_DESTROY] = CreateConVar("titan_sidequests_destroy_seconds", "0", "Seconds on the destroy team contract's clock (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_CAPTURE] = CreateConVar("titan_sidequests_capture_seconds", "0", "Seconds on the capture team contract's clock (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_EXTRACT] = CreateConVar("titan_sidequests_extract_seconds", "90", "Seconds on the extract team contract's clock (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_LINE] = CreateConVar("titan_sidequests_line_seconds", "60", "Seconds on the hold the line team contract's clock (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_CRITS] = CreateConVar("titan_sidequests_crits_seconds", "30", "Seconds of the crit window team contract (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_NOUPGRADES] = CreateConVar("titan_sidequests_noupgrades_seconds", "1800", "Longest no upgrades round in seconds; it runs for one wave and fails only past this (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_GIANT] = CreateConVar("titan_sidequests_giant_seconds", "120", "Seconds on the giant hunt team contract's clock (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_MONEY] = CreateConVar("titan_sidequests_money_seconds", "90", "Seconds on the money magnet team contract's clock (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_BUSTER] = CreateConVar("titan_sidequests_buster_seconds", "45", "Seconds on the Sentry Buster team contract's clock (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_HOTZONE] = CreateConVar("titan_sidequests_hotzone_seconds", "90", "Seconds of the hot zone race; the team that held it longest wins (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_CRATE] = CreateConVar("titan_sidequests_crate_seconds", "120", "Seconds on the crate drop race's clock (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_WANTED] = CreateConVar("titan_sidequests_wanted_seconds", "120", "Seconds of the wanted race; the WANTED player's team wins if they are not killed by then (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_KING] = CreateConVar("titan_sidequests_king_seconds", "180", "Seconds on the King's guard race's clock; no King killed by then fails it (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_WAGER] = CreateConVar("titan_sidequests_wager_seconds", "120", "Seconds of Merasmus' wager race; more kills of the called type wins (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_PUMPKIN] = CreateConVar("titan_sidequests_pumpkin_seconds", "120", "Seconds of the pumpkin harvest race; a destroyed pumpkin scores 1, an enemy its blast kills 1 more, more points wins (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_GOLDRUSH] = CreateConVar("titan_sidequests_goldrush_seconds", "60", "Seconds of the gold rush race; the team with more Australium bars wins (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_DUCKS] = CreateConVar("titan_sidequests_ducks_seconds", "90", "Seconds on the duck hunt race's clock; the team with more ducks wins (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_HEIST] = CreateConVar("titan_sidequests_heist_seconds", "120", "Seconds on the intel heist race's clock (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_CART] = CreateConVar("titan_sidequests_cart_seconds", "150", "Seconds on the cart race's clock (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_DEFUSE] = CreateConVar("titan_sidequests_defuse_seconds", "60", "Seconds on the defuse the bomb team contract's clock (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_TANK] = CreateConVar("titan_sidequests_tank_seconds", "90", "Seconds on the rogue Tank team contract's clock (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_SNIPER] = CreateConVar("titan_sidequests_sniper_seconds", "60", "Seconds on the sniper nest team contract's clock (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_SUPPLY] = CreateConVar("titan_sidequests_supply_seconds", "90", "Seconds on the supply run team contract's clock (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_LASTSTAND] = CreateConVar("titan_sidequests_laststand_seconds", "60", "Seconds on the last stand team contract's clock (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_FORT] = CreateConVar("titan_sidequests_fort_seconds", "300", "Seconds on the Defend the Fort team contract's clock, counted from the end of setup (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_TARGET] = CreateConVar("titan_sidequests_target_seconds", "180", "Seconds on the target elimination contract's clock; no target killed by then fails it (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_QUIZ] = CreateConVar("titan_sidequests_quiz_seconds", "45", "Seconds on the quiz contract's clock (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqKindSeconds[SQ_KIND_TYPEWORD] = CreateConVar("titan_sidequests_quick_seconds", "60", "Seconds on the clock of every quick contract: words, maths, class, taunt, build, kill, pack and memory (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	for (int kind = SQ_KIND_TYPEWORD + 1; kind <= SQ_KIND_REVERSE; kind++)
	{
		g_cvSqKindSeconds[kind] = g_cvSqKindSeconds[SQ_KIND_TYPEWORD];
	}
	g_cvSqKindSeconds[SQ_KIND_SIMON] = CreateConVar("titan_sidequests_simon_seconds", "50", "Seconds on the clock of Titan.TF says; its six calls need up to 47 (0: titan_sidequests_seconds).", _, true, 0.0, true, 1800.0);
	g_cvSqLineCrossings = CreateConVar("titan_sidequests_line_crossings", "0", "Enemy crossings that fail hold the line (0: 3, and 1 on MvM).", _, true, 0.0, true, 20.0);
	g_cvSqCritsCond = CreateConVar("titan_sidequests_crits_cond", "0", "Crit window boost: 1 crits, 2 mini-crits, 0 crits on MvM and mini-crits elsewhere.", _, true, 0.0, true, 2.0);
}

/** The clock of `kind`: its own setting, else titan_sidequests_seconds; at least 30 s. */
int SideQuest_KindSeconds(int kind)
{
	int seconds = SideQuest_KindSetting(g_cvSqKindSeconds[kind].IntValue, g_cvSqSeconds.IntValue);
	return seconds < 30 ? 30 : seconds;
}

bool SideQuest_IsActive()
{
	return g_iSqKind != SQ_KIND_NONE;
}

/** A human (not our bots) alive on `team`. */
bool SideQuest_IsLiving(int client, int team)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !g_bSqBot[client]
		&& GetClientTeam(client) == team && IsPlayerAlive(client);
}

/** The team that is not `team` (RED for BLU and back). */
int SideQuest_Enemy(int team)
{
	return team == view_as<int>(TFTeam_Red) ? view_as<int>(TFTeam_Blue) : view_as<int>(TFTeam_Red);
}

/** MvM: the robots' team, BLU unless Attack on Teufort has the players there. */
int SideQuest_RobotTeam()
{
	return SideQuest_Enemy(Titan_HumanTeam());
}

/** Humans on RED or BLU who are not AFK (the random draws' head-count, #1957). */
int SideQuest_CountPlaying()
{
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (QL_IsHuman(client) && GetClientTeam(client) > view_as<int>(TFTeam_Spectator) && !TitanAfk_Is(client))
		{
			count++;
		}
	}
	return count;
}

/** Humans on `team` who are not AFK (#1957). */
int SideQuest_CountTeam(int team)
{
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (QL_IsHuman(client) && GetClientTeam(client) == team && !TitanAfk_Is(client))
		{
			count++;
		}
	}
	return count;
}

/** Seconds left on the clock. */
int SideQuest_Left()
{
	int left = RoundToCeil(g_flSqEndsAt - GetGameTime());
	return left < 0 ? 0 : left;
}

void SideQuest_TeamLabel(int team, char[] out, int maxlen)
{
	strcopy(out, maxlen, team == view_as<int>(TFTeam_Red) ? "RED" : "BLU");
}

void SideQuest_TeamColor(int team, char[] out, int maxlen)
{
	strcopy(out, maxlen, team == view_as<int>(TFTeam_Red) ? QL_COLOR_RED : QL_COLOR_BLUE);
}
