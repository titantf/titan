// titan-mvm: the rules of the robot heads (#883): which head a robot leaves, how often, how it
// looks, who reaches it and how it fades, the bosses of Freak Fortress with a head (#4163),
// and who gets one in Slender Fortress (#4593). Pure functions (tests/test-titan-mvm-heads.sp).

#define HEADS_ROBOT 0
#define HEADS_GIANT 1
#define HEADS_BOSS 2
#define HEADS_BUSTER 3
#define HEADS_SIZES 4
#define HEADS_FF2 4             // a Freak Fortress boss: not a robot, so not in the table of chances
#define HEADS_SF 5              // a Slender Fortress boss, the same

#define HEADS_REACH 48.0        // how far to the side a defender picks a head up
#define HEADS_REACH_DOWN 24.0   // ... below their feet
#define HEADS_REACH_UP 96.0     // ... and above them
#define HEADS_FADE_SECONDS 4.0  // the last seconds of a head on the ground
#define HEADS_GIANT_SCALE 1.75  // a giant whose class has no giant head gib
#define HEADS_BUSTER_SCALE 0.3  // the Buster's head is a small Buster

#define BOSS_HEAD_KEY_BYTES 64
#define BOSS_HEAD_SCALE 0.4             // a small figure of the boss
#define SLENDER_HEAD_HEIGHT 32.0        // ... as tall as this: these bosses have every size
#define BOSS_HEAD_ROUND_SECONDS 30.0    // a shorter round is no fight
#define BOSS_HEAD_STILL_SECONDS 60.0    // a boss who touched nothing this long is away

/** Each boss: its name in the game, in characters.cfg, and its model (tested: scripts/game/boss-heads.test.ts). */
static const char g_sBossHeads[][3][72] = {
	{ "Saxton Hale", "saxtonhale", "models/player/saxton_hale_jungle_inferno/saxton_hale.mdl" },
	{ "The Blitzkrieg", "blitzkrieg", "models/freak_fortress_2/shadow93/dmedic/d_medic2_fix2.mdl" },
	{ "Horseless Headless Horsemann Jr.", "hhh_hale", "models/player/saxton_hale/hhh_jr_mk3.mdl" },
	{ "Gray Mann", "graymann", "models/freak_fortress_2/graymann/graymann.mdl" },
	{ "Ninja Spy", "ninjaspy", "models/freak_fortress_2/ninjaspy/ninjaspy_v2_2.mdl" },
	{ "Vagineer", "vagineer_hale", "models/player/saxton_hale/vagineer_v151.mdl" },
	{ "Christian Brutal Sniper", "brutal_sniper_hale", "models/player/saxton_hale/cbs_v6.mdl" },
	{ "Easter Bunny", "easterbunny", "models/player/saxton_hale/easter_demo.mdl" },
	{ "GentleSpy", "gentlespy", "models/freak_fortress_2/gentlespy/the_gentlespy_v3.mdl" },
	{ "Demopan", "demopan", "models/freak_fortress_2/demopan/giant_shako.mdl" },
	{ "Seeman", "seeman", "models/freak_fortress_2/seeman/seeman_v0.mdl" },
	{ "Seeldier", "seeldier", "models/freak_fortress_2/seeman/seeldier_v0.mdl" },
	{ "Epic Scout", "epicscout", "models/freak_fortress_2/epic/scout.mdl" }
};

/** The boss with this name in the game, -1 for one without a head. */
stock int BossHead_Of(const char[] name)
{
	for (int boss = 0; boss < sizeof(g_sBossHeads); boss++)
	{
		if (StrEqual(g_sBossHeads[boss][0], name, false))
		{
			return boss;
		}
	}
	return -1;
}

stock void BossHead_Name(int boss, char[] out, int maxlen)
{
	strcopy(out, maxlen, g_sBossHeads[boss][0]);
}

/** The boss as `items.head.keep` names it. */
stock void BossHead_Key(int boss, char[] out, int maxlen)
{
	strcopy(out, maxlen, g_sBossHeads[boss][1]);
}

/** The model of the head and how big it is drawn. Demopan looks like any Demoman: his is the big hat he drops. */
stock float BossHead_Model(int boss, char[] out, int maxlen)
{
	strcopy(out, maxlen, g_sBossHeads[boss][2]);
	return StrEqual(g_sBossHeads[boss][1], "demopan") ? 1.0 : BOSS_HEAD_SCALE;
}

/** A Freak Fortress or Versus Saxton Hale map, not a Deathrun one. */
stock bool BossHead_IsMap(const char[] map)
{
	return StrContains(map, "ff2_", false) == 0 || StrContains(map, "vsh_", false) == 0;
}

/** A real win over a boss: an enemy killed it in a full round, enough real players were there, and it was not away. */
stock bool BossHead_Fair(bool killed, int players, int least, float seconds, float still)
{
	return killed && players >= least && seconds >= BOSS_HEAD_ROUND_SECONDS && still <= BOSS_HEAD_STILL_SECONDS;
}

/** The head of a boss, not of a robot: the site takes a few a day of them and may refuse. */
stock bool BossHead_Is(int size)
{
	return size == HEADS_FF2 || size == HEADS_SF;
}

/** Slender Fortress: this player got out, or was in the round when RED won it. Who was caught, a ghost or a proxy is not `inRound`. */
stock bool SlenderHead_Made(bool inRound, bool escaped, bool redWon)
{
	return inRound && (escaped || redWon);
}

/** ... and may get a head for it: at the keys, in a round with enough real players that staff did not end. */
stock bool SlenderHead_Fair(bool made, bool active, bool forced, int players, int least)
{
	return made && active && !forced && players >= least;
}

/** How big a model of this height is drawn, so that every boss is the same small figure. */
stock float SlenderHead_Scale(float height)
{
	if (height < 1.0)
	{
		return BOSS_HEAD_SCALE; // the model does not say
	}
	float scale = SLENDER_HEAD_HEIGHT / height;
	return scale > 1.0 ? 1.0 : scale < 0.05 ? 0.05 : scale;
}

/** True when the site refused a boss head because it does not know it: an older site, or another table. */
stock bool BossHead_Unknown(const char[] code)
{
	return StrEqual(code, "INVALID_PAYLOAD") || StrEqual(code, "ITEM_NOT_FOUND");
}

stock int Heads_Size(bool buster, bool boss, bool giant)
{
	if (buster)
	{
		return HEADS_BUSTER;
	}
	if (boss)
	{
		return HEADS_BOSS;
	}
	return giant ? HEADS_GIANT : HEADS_ROBOT;
}

/** Heads per 1,000 destroyed robots of this size, at charge tier 0..3 (charge.sp) and `scale` percent. */
stock int Heads_Chance(int size, int tier, int scale)
{
	static const int base[HEADS_SIZES] = { 60, 400, 1000, 250 };
	static const int second[4] = { 0, 200, 700, 1000 };
	if (size < 0 || size >= HEADS_SIZES || scale <= 0)
	{
		return 0;
	}
	int first = base[size];
	int extra = tier >= 0 && tier < sizeof(second) ? second[tier] : 0;
	int chance = first + ((1000 - first) * extra + 500) / 1000;
	chance = chance * scale / 100;
	return chance > 1000 ? 1000 : chance;
}

/** A wave of `mission` begins: true when it is not the `last` one, which it then is. No name: not known, nothing changes. */
stock bool Heads_NewMission(char[] last, int maxlen, const char[] mission)
{
	if (mission[0] == '\0' || StrEqual(last, mission, false))
	{
		return false;
	}
	strcopy(last, maxlen, mission);
	return true;
}

/** The size as `items.head.keep` names it. */
stock void Heads_SizeId(int size, char[] out, int maxlen)
{
	switch (size)
	{
		case HEADS_GIANT: strcopy(out, maxlen, "giant");
		case HEADS_BOSS: strcopy(out, maxlen, "boss");
		case HEADS_BUSTER: strcopy(out, maxlen, "buster");
		case HEADS_FF2: strcopy(out, maxlen, "ff2");
		case HEADS_SF: strcopy(out, maxlen, "sf");
		default: strcopy(out, maxlen, "robot");
	}
}

/**
 * The model of a head and how big it is drawn. `class` is TFClassType 1..9 (anything else is a
 * Soldier). TF2 has no head gib for the Engineer robot and the Sentry Buster: the Engineer gets
 * the worker robot's, the Buster a small copy of itself.
 */
stock float Heads_Model(int class, int size, char[] out, int maxlen)
{
	static const char names[][] = { "", "scout", "sniper", "soldier", "demo", "medic", "heavy", "pyro", "spy", "" };
	static const bool hasGiant[] = { false, true, false, true, true, false, true, true, false, false };
	if (size == HEADS_BUSTER)
	{
		strcopy(out, maxlen, "models/bots/demo/bot_sentry_buster.mdl");
		return HEADS_BUSTER_SCALE;
	}
	if (class < 1 || class > 9)
	{
		class = 3;
	}
	bool big = size == HEADS_GIANT || size == HEADS_BOSS;
	if (big && hasGiant[class])
	{
		FormatEx(out, maxlen, "models/bots/gibs/%sbot_gib_boss_head.mdl", names[class]);
		return 1.0;
	}
	if (class == 9)
	{
		strcopy(out, maxlen, "models/bots/bot_worker/bot_worker_head_gib.mdl");
	}
	else
	{
		FormatEx(out, maxlen, "models/bots/gibs/%sbot_gib_head.mdl", names[class]);
	}
	return big ? HEADS_GIANT_SCALE : 1.0;
}

/** Robots are BLU: skin 1 of every head gib. The Buster model has one skin. */
stock int Heads_Skin(int size)
{
	return size == HEADS_BUSTER ? 0 : 1;
}

/** A defender standing at `feet` walks over the head at `head`. */
stock bool Heads_InReach(const float feet[3], const float head[3])
{
	float x = head[0] - feet[0], y = head[1] - feet[1], z = head[2] - feet[2];
	return x * x + y * y <= HEADS_REACH * HEADS_REACH && z >= -HEADS_REACH_DOWN && z <= HEADS_REACH_UP;
}

/** Opacity 0..255 with `left` seconds to go. */
stock int Heads_Alpha(float left)
{
	if (left >= HEADS_FADE_SECONDS)
	{
		return 255;
	}
	return left <= 0.0 ? 0 : RoundToFloor(255.0 * left / HEADS_FADE_SECONDS);
}
