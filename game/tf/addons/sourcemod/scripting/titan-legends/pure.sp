// titan-legends: the pure part of the legend fight (no game state): class
// names, giant robot models, the weapon slot of an item, the legend picked to
// spawn, the per-hit cap and the health a kill reports. Included by
// titan-legends.sp before globals.sp, and by tests/test-titan-legends.sp,
// which runs these functions inside SourceMod. Needs <sourcemod> first.
// Classes are TFClassType values as int (1 scout … 9 engineer, 0 unknown),
// so this file does not need <tf2>.

/** Most damage one hit scores and deals (titan-seasonal/boss.sp MAX_BOSS_DAMAGE, contract LEGEND_HIT_CAP). */
#define LEGENDS_HIT_CAP 150.0
/** Largest robot health, on the server and in `remaining` of a kill (contract LEGEND_ROBOT_MAX, #1464). */
#define LEGENDS_ROBOT_MAX 10000000

/** API class keys (contract LEGEND_CLASSES), indexed by TFClassType. */
static const char g_sLegendClassKeys[][] =
{
	"", "scout", "sniper", "soldier", "demoman", "medic", "heavy", "pyro", "spy", "engineer"
};

/** Giant robot model of each class (the boss model where TF2 has one). */
static const char g_sLegendRobotModels[][] =
{
	"",
	"models/bots/scout_boss/bot_scout_boss.mdl",
	"models/bots/sniper/bot_sniper.mdl",
	"models/bots/soldier_boss/bot_soldier_boss.mdl",
	"models/bots/demo_boss/bot_demo_boss.mdl",
	"models/bots/medic/bot_medic.mdl",
	"models/bots/heavy_boss/bot_heavy_boss.mdl",
	"models/bots/pyro_boss/bot_pyro_boss.mdl",
	"models/bots/spy/bot_spy.mdl",
	"models/bots/engineer/bot_engineer.mdl"
};

#define LEGENDS_CLASS_SPY      8

/**
 * Law codes that hit the legend at the front, on every server (contract
 * isLegendPlayCode: the damage table of @hype/contracts/legends-damage and the
 * weak points). Not boss_damage: a hit on the robot is `legend:<legendId>`.
 */
static const char g_sLegendPlayCodes[][] =
{
	"kill", "assist", "capture_point", "capture_flag", "capture_block", "reset_bomb",
	"destroy_building", "revive_player", "destroy_tank", "heal",
	"kill_airborne", "headshot_damage", "kill_crit", "direct_projectile", "stun", "deflect", "ignite"
};

/** True for a Law code the server turns into damage on the front legend. */
bool Legends_IsPlayCode(const char[] code)
{
	for (int i = 0; i < sizeof(g_sLegendPlayCodes); i++)
	{
		if (StrEqual(code, g_sLegendPlayCodes[i]))
		{
			return true;
		}
	}
	return false;
}

/** Powers (contract LEGEND_POWERS), by key. */
enum
{
	LegendPower_None = 0,
	LegendPower_SentryNest,
	LegendPower_RocketJump,
	LegendPower_Larper,
	LegendPower_ArrowVolley,
	LegendPower_RevengeCrits,
	LegendPower_Cloak,
	LegendPower_Kritzkrieg,
	LegendPower_Brawl,
	LegendPower_Mimic
};

static const char g_sLegendPowerKeys[][] =
{
	"none", "sentryNest", "rocketJump", "larper", "arrowVolley", "revengeCrits", "cloak",
	"kritzkrieg", "brawl", "mimic"
};

/** Powers `mimic` may borrow: the ones that work with any class and any weapon. */
static const int g_iLegendMimicPowers[] =
{
	LegendPower_SentryNest, LegendPower_RocketJump, LegendPower_ArrowVolley,
	LegendPower_RevengeCrits, LegendPower_Cloak, LegendPower_Kritzkrieg, LegendPower_Brawl,
	LegendPower_Larper
};

static const char g_sLegendPowerNames[][] =
{
	"", "Sentry Nest", "Rocket Jump", "The Larper", "Arrow Volley", "Revenge Crits", "Cloak",
	"Kritzkrieg", "Brawl", "Mimic"
};

/** The power `mimic` borrows for a roll in [0, 1); never mimic or none. */
int Legends_MimicPower(float roll)
{
	int i = RoundToFloor(roll * float(sizeof(g_iLegendMimicPowers)));
	if (i < 0)
	{
		i = 0;
	}
	if (i >= sizeof(g_iLegendMimicPowers))
	{
		i = sizeof(g_iLegendMimicPowers) - 1;
	}
	return g_iLegendMimicPowers[i];
}

/** A power's name in plain words, for chat. */
void Legends_PowerName(int power, char[] name, int maxlen)
{
	strcopy(name, maxlen, power > 0 && power < sizeof(g_sLegendPowerNames) ? g_sLegendPowerNames[power] : "");
}

/** Power of an API power key; an unknown key is no power. `barrage` (the old key, #973) is The Larper. */
int Legends_PowerFromKey(const char[] key)
{
	if (StrEqual(key, "barrage"))
	{
		return LegendPower_Larper;
	}
	for (int i = 1; i < sizeof(g_sLegendPowerKeys); i++)
	{
		if (StrEqual(key, g_sLegendPowerKeys[i]))
		{
			return i;
		}
	}
	return LegendPower_None;
}

/** TFClassType (as int) of an API class key, 0 when unknown or empty. */
int Legends_ClassFromKey(const char[] key)
{
	for (int i = 1; i < sizeof(g_sLegendClassKeys); i++)
	{
		if (StrEqual(key, g_sLegendClassKeys[i], false))
		{
			return i;
		}
	}
	return 0;
}

/** Largest item definition index the ledger takes (contract LEGEND_DEFINDEX_MAX). */
#define LEGENDS_DEFINDEX_MAX 999999

/** Ledger team key of a team index (2 red, 3 blu), "" for any other. */
void Legends_TeamKey(int team, char[] key, int maxlen)
{
	strcopy(key, maxlen, team == 2 ? "red" : (team == 3 ? "blu" : ""));
}

/** Ledger class key of a TFClassType (as int), "" when unknown. */
void Legends_ClassKey(int classType, char[] key, int maxlen)
{
	strcopy(key, maxlen, classType > 0 && classType < sizeof(g_sLegendClassKeys) ? g_sLegendClassKeys[classType] : "");
}

/** True for an item definition index the ledger takes (0 to LEGENDS_DEFINDEX_MAX). */
bool Legends_IsDefindex(int defindex)
{
	return defindex >= 0 && defindex <= LEGENDS_DEFINDEX_MAX;
}

/**
 * The attacker's detail for the contribution ledger (#1118), the last three
 * parts of a counter key: `<class>:<defindex>:<team>`. A part not known is
 * "x", which the API stores as not known (the amount still counts).
 */
void Legends_DetailParts(int classType, int defindex, int team, char[] out, int maxlen)
{
	char cls[16], idx[12], side[8];
	Legends_ClassKey(classType, cls, sizeof(cls));
	Legends_TeamKey(team, side, sizeof(side));
	if (Legends_IsDefindex(defindex))
	{
		IntToString(defindex, idx, sizeof(idx));
	}
	FormatEx(out, maxlen, "%s:%s:%s", cls[0] != '\0' ? cls : "x", idx[0] != '\0' ? idx : "x", side[0] != '\0' ? side : "x");
}

/**
 * True for a Law code whose weapon the ledger can name (the weapon in hand):
 * kills, damage and heals; not captures, blocks, the bomb reset or a revive.
 */
bool Legends_CodeHasWeapon(const char[] code)
{
	return !StrEqual(code, "capture_point") && !StrEqual(code, "capture_flag")
		&& !StrEqual(code, "capture_block") && !StrEqual(code, "reset_bomb")
		&& !StrEqual(code, "revive_player");
}

/** Giant robot model of a class; false (empty) for an unknown class. */
bool Legends_RobotModel(int classType, char[] model, int maxlen)
{
	model[0] = '\0';
	if (classType <= 0 || classType >= sizeof(g_sLegendRobotModels))
	{
		return false;
	}
	strcopy(model, maxlen, g_sLegendRobotModels[classType]);
	return true;
}

/**
 * Weapon slot (GetPlayerWeaponSlot / TF2_RemoveWeaponSlot) of an item from its
 * loadout slot (tf_econ_data: 0 primary, 1 secondary, 2 melee, 4 building,
 * 5 pda, 6 pda2). The spy's revolver is a "secondary" item in weapon slot 0
 * and its sapper a "building" item in slot 1. -1 when the item is not a
 * weapon we hand out (cosmetic, action or taunt slots).
 */
int Legends_WeaponSlot(int classType, int loadoutSlot)
{
	if (classType == LEGENDS_CLASS_SPY)
	{
		switch (loadoutSlot)
		{
			case 1: return 0;
			case 4: return 1;
		}
	}
	switch (loadoutSlot)
	{
		case 0, 1, 2: return loadoutSlot;
		case 5: return 3;
		case 6: return 4;
	}
	return -1;
}

/** A MongoDB ObjectId (24 hex characters), the only legend id the API accepts. */
bool Legends_IsObjectId(const char[] id)
{
	int len = strlen(id);
	if (len != 24)
	{
		return false;
	}
	for (int i = 0; i < len; i++)
	{
		int c = id[i];
		if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')))
		{
			return false;
		}
	}
	return true;
}

/**
 * Index of the legend to spawn (#871): a random one of the candidates that can
 * fight (a known class and pool health left), never `lastSlot` (the legend this
 * server fought last) while another one can fight. Every awake legend the API
 * lists can come up, wave after wave, with no daily lock to one legend. `roll`
 * is any random number (GetURandomInt()); the same roll gives the same pick.
 * -1 when none can fight.
 */
int Legends_PickIndex(const int[] slots, const bool[] canFight, int count, int lastSlot, int roll)
{
	int fresh = 0, any = 0;
	for (int i = 0; i < count; i++)
	{
		if (canFight[i])
		{
			any++;
			if (slots[i] != lastSlot)
			{
				fresh++;
			}
		}
	}
	if (any == 0)
	{
		return -1;
	}
	bool avoidLast = fresh > 0;
	int pick = (roll & 0x7FFFFFFF) % (avoidLast ? fresh : any);
	for (int i = 0; i < count; i++)
	{
		if (!canFight[i] || (avoidLast && slots[i] == lastSlot))
		{
			continue;
		}
		if (pick == 0)
		{
			return i;
		}
		pick--;
	}
	return -1;
}

/** Base health of a class (TF2), 0 for an unknown class. */
int Legends_ClassBaseHealth(int classType)
{
	switch (classType)
	{
		case 3: return 200;
		case 4, 7: return 175;
		case 5: return 150;
		case 6: return 300;
		case 1, 2, 8, 9: return 125;
	}
	return 0;
}

/** One hit, capped at LEGENDS_HIT_CAP (never negative). */
float Legends_CapHit(float damage)
{
	if (damage < 0.0)
	{
		return 0.0;
	}
	return damage > LEGENDS_HIT_CAP ? LEGENDS_HIT_CAP : damage;
}

/** Damage a hit scores on the pool: the capped hit, at most the robot's health left. */
int Legends_Credit(float capped, int health)
{
	int points = RoundFloat(capped);
	if (points > health)
	{
		points = health;
	}
	return points < 0 ? 0 : points;
}

/**
 * Health a legend robot keeps after one hit (#1152): its health `before` the
 * hit less what the damage hook let through (`allowed`). TF2 adds crit and
 * headshot damage after that hook, so the post hook holds the robot here. -1
 * when nothing holds it: no hit seen, no limit set, or the hit may kill.
 */
int Legends_HitFloor(int before, int allowed)
{
	if (before <= 0 || allowed < 0)
	{
		return -1;
	}
	int kept = before - allowed;
	return kept > 0 ? kept : -1;
}

/**
 * Health of the robot on this server: the legend's robot health, never more
 * than the pool has left (so the robot holding the last points is the final
 * blow), at least 1, at most LEGENDS_ROBOT_MAX.
 */
int Legends_RobotHealth(int robotHealth, int poolHealth)
{
	int health = robotHealth < poolHealth ? robotHealth : poolHealth;
	if (health > LEGENDS_ROBOT_MAX)
	{
		health = LEGENDS_ROBOT_MAX;
	}
	return health < 1 ? 1 : health;
}

/**
 * `remaining` of `legend.killed`: the robot health no scored hit took. The
 * fatal hit records it (`fatalRemaining`, 0 when a player's hit emptied the
 * robot, its health when a kill trigger did); a death that skipped the damage
 * hooks (slay) reports the last known health. Clamped to [0, robotHealth].
 */
int Legends_Remaining(int fatalRemaining, int lastHealth, int robotHealth)
{
	int remaining = fatalRemaining >= 0 ? fatalRemaining : lastHealth;
	if (remaining > robotHealth)
	{
		remaining = robotHealth;
	}
	return remaining < 0 ? 0 : remaining;
}

/**
 * A wave window whose legend is gone opens again for the next one (#910): only
 * in a mission of one wave (`maxWaves` 1, usually long), `interval` seconds
 * after the last legend left (`sinceGone`). An interval of 0 or less turns it
 * off; a mission of several waves keeps one legend per wave.
 */
bool Legends_RespawnDue(int maxWaves, float interval, float sinceGone)
{
	return maxWaves == 1 && interval > 0.0 && sinceGone >= interval;
}

/* ------------------------- scaling (#862, #1052) -------------------------- */

// The one robot health scaling of every mode. The rest of scaling and the
// neutral legend's pure rules are in pure-scale.sp.

/**
 * The legend's robot health for the humans in the fight and the mode (#862,
 * #1052): the roster's robot health times (1 + perHuman x humans) times the
 * mode's multiplier. Humans count up to `humanCap`. With perHuman 0.5 that is
 * (2 + humans) / 2: 1.5x alone, 6x with 10 players. At least 1, at most
 * LEGENDS_ROBOT_MAX; Legends_RobotHealth then caps it by the pool.
 */
int Legends_ScaledRobotHealth(int robotHealth, int humans, float perHuman, int humanCap, float modeMult)
{
	if (humans < 0)
	{
		humans = 0;
	}
	if (humanCap >= 0 && humans > humanCap)
	{
		humans = humanCap;
	}
	if (perHuman < 0.0)
	{
		perHuman = 0.0;
	}
	if (modeMult < 0.0)
	{
		modeMult = 0.0;
	}
	float health = float(robotHealth) * (1.0 + perHuman * float(humans)) * modeMult;
	if (health >= float(LEGENDS_ROBOT_MAX))
	{
		return LEGENDS_ROBOT_MAX;
	}
	int rounded = RoundToFloor(health + 0.5);
	return rounded < 1 ? 1 : rounded;
}

/** Map prefixes where the story brings its own boss (#1155): Machine Attacks, as titan-modes' machine-attacks.ini. */
#define LEGENDS_STORY_MAPS "mvm_ma_ mvm_machine_attacks_ ma_"

/**
 * `map` (the display name: a workshop map without its folder) starts with one
 * of the space-separated `prefixes` (any case): its story has a scripted boss
 * (the Titan Robot of Machine Attacks) that a legend must never stand in for (#1155).
 */
bool Legends_StoryMap(const char[] map, const char[] prefixes)
{
	char list[16][32];
	int count = ExplodeString(prefixes, " ", list, sizeof(list), sizeof(list[]));
	for (int i = 0; i < count; i++)
	{
		TrimString(list[i]);
		int length = strlen(list[i]);
		if (length > 0 && strncmp(map, list[i], length, false) == 0)
		{
			return true;
		}
	}
	return false;
}

/**
 * A legend may come now (#1155): on a story-boss map only an admin's
 * sm_spawnlegend brings one; the wave, the one-wave cadence and the Legend
 * Eggs are refused there. Every other map is as before.
 */
bool Legends_StoryAllows(bool storyMap, bool byAdmin)
{
	return !storyMap || byAdmin;
}

/**
 * One legend life's damage (#1155): `damage[i]` is player i's scored damage
 * (index 0 unused, as g_iBossDamage). Returns the total; hitters: how many
 * players scored, top: the most one player scored.
 */
int Legends_DamageSummary(const int[] damage, int size, int &hitters, int &top)
{
	int total = 0;
	hitters = 0;
	top = 0;
	for (int i = 1; i < size; i++)
	{
		if (damage[i] > 0)
		{
			total += damage[i];
			hitters++;
			top = damage[i] > top ? damage[i] : top;
		}
	}
	return total;
}

/** How a legend's life ended, for its damage log line (#1155). */
void Legends_LifeEnd(bool leaving, bool alive, char[] out, int maxlen)
{
	strcopy(out, maxlen, leaving ? "disconnected" : (alive ? "removed" : "killed"));
}
