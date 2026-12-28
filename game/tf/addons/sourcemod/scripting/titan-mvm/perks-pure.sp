// titan-mvm: the rules of the gauntlet perks (#883): the perks, what a level of each does, how
// often the better ones are offered and which three a defender may pick from. Pure functions
// (tests/test-titan-mvm-perks.sp).

#define PERKS_QUICK_HANDS 0
#define PERKS_SANDBAG 1
#define PERKS_STEADY_AIM 2
#define PERKS_FLEET_FOOT 3
#define PERKS_DEEP_POCKETS 4
#define PERKS_THICK_SKIN 5
#define PERKS_BLOODTHIRST 6     // the first Strange one
#define PERKS_RAPID_FIRE 7
#define PERKS_SECOND_WIND 8
#define PERKS_GIANT_SLAYER 9
#define PERKS_OVERHEAL 10
#define PERKS_SCAVENGER 11
#define PERKS_GLASS_CANNON 12   // the first Unusual one
#define PERKS_KILLING_SPREE 13
#define PERKS_PHOENIX 14
#define PERKS_COUNT 15

#define PERKS_UNIQUE 0
#define PERKS_STRANGE 1
#define PERKS_UNUSUAL 2

#define PERKS_OFFERS 3
#define PERKS_BLOODTHIRST_PERCENT 5.0   // max health healed per robot kill and level
#define PERKS_SCAVENGER_PERCENT 30      // robot kills that drop ammo, per level
#define PERKS_SPREE_KILLS 3
#define PERKS_SPREE_SECONDS 5.0

stock void Perks_Name(int perk, char[] out, int maxlen)
{
	switch (perk)
	{
		case PERKS_QUICK_HANDS: strcopy(out, maxlen, "Quick Hands");
		case PERKS_SANDBAG: strcopy(out, maxlen, "Sandbag Plating");
		case PERKS_STEADY_AIM: strcopy(out, maxlen, "Steady Aim");
		case PERKS_FLEET_FOOT: strcopy(out, maxlen, "Fleet Foot");
		case PERKS_DEEP_POCKETS: strcopy(out, maxlen, "Deep Pockets");
		case PERKS_THICK_SKIN: strcopy(out, maxlen, "Thick Skin");
		case PERKS_BLOODTHIRST: strcopy(out, maxlen, "Bloodthirst");
		case PERKS_RAPID_FIRE: strcopy(out, maxlen, "Rapid Fire");
		case PERKS_SECOND_WIND: strcopy(out, maxlen, "Second Wind");
		case PERKS_GIANT_SLAYER: strcopy(out, maxlen, "Giant Slayer");
		case PERKS_OVERHEAL: strcopy(out, maxlen, "Overheal");
		case PERKS_SCAVENGER: strcopy(out, maxlen, "Scavenger");
		case PERKS_GLASS_CANNON: strcopy(out, maxlen, "Glass Cannon");
		case PERKS_KILLING_SPREE: strcopy(out, maxlen, "Killing Spree");
		case PERKS_PHOENIX: strcopy(out, maxlen, "Phoenix");
		default: out[0] = '\0';
	}
}

/** What the perk does at `level`, at most 32 characters (one menu line). */
stock void Perks_Line(int perk, int level, char[] out, int maxlen)
{
	switch (perk)
	{
		case PERKS_QUICK_HANDS: FormatEx(out, maxlen, "%d%% shorter reloads", 15 * level);
		case PERKS_SANDBAG: FormatEx(out, maxlen, "+%d%% max health", 10 * level);
		case PERKS_STEADY_AIM: FormatEx(out, maxlen, "+%d%% damage", 8 * level);
		case PERKS_FLEET_FOOT: FormatEx(out, maxlen, "+%d%% move speed", 7 * level);
		case PERKS_DEEP_POCKETS: FormatEx(out, maxlen, "+%d%% clip and ammo", 25 * level);
		case PERKS_THICK_SKIN: FormatEx(out, maxlen, "-%d%% damage taken", 7 * level);
		case PERKS_BLOODTHIRST: FormatEx(out, maxlen, "+%d%% health per robot kill", RoundToNearest(PERKS_BLOODTHIRST_PERCENT) * level);
		case PERKS_RAPID_FIRE: FormatEx(out, maxlen, "%d%% less time between shots", 10 * level);
		case PERKS_SECOND_WIND: FormatEx(out, maxlen, "Survive %d deadly hit%s a wave", level, level == 1 ? "" : "s");
		case PERKS_GIANT_SLAYER: FormatEx(out, maxlen, "+%d%% damage to giants and tanks", 20 * level);
		case PERKS_OVERHEAL: FormatEx(out, maxlen, "+%d%% overheal from Medics", 40 * level);
		case PERKS_SCAVENGER: FormatEx(out, maxlen, "%d%% of your kills drop ammo", PERKS_SCAVENGER_PERCENT * level);
		case PERKS_GLASS_CANNON: strcopy(out, maxlen, "+35% damage, -30% max health");
		case PERKS_KILLING_SPREE: strcopy(out, maxlen, "3 quick kills give mini-crits");
		case PERKS_PHOENIX: strcopy(out, maxlen, "Explode, back in 10 s, 1x a wave");
		default: out[0] = '\0';
	}
}

stock int Perks_Quality(int perk)
{
	if (perk >= PERKS_GLASS_CANNON)
	{
		return PERKS_UNUSUAL;
	}
	return perk >= PERKS_BLOODTHIRST ? PERKS_STRANGE : PERKS_UNIQUE;
}

stock void Perks_QualityName(int quality, char[] out, int maxlen)
{
	switch (quality)
	{
		case PERKS_STRANGE: strcopy(out, maxlen, "Strange");
		case PERKS_UNUSUAL: strcopy(out, maxlen, "Unusual");
		default: strcopy(out, maxlen, "Unique");
	}
}

/** 3 levels of a Unique perk, 2 of a Strange and 1 of an Unusual one. */
stock int Perks_MaxLevel(int perk)
{
	return 3 - Perks_Quality(perk);
}

/** "Quick Hands II"; a perk with one level has no numeral. */
stock void Perks_Title(int perk, int level, char[] out, int maxlen)
{
	Perks_Name(perk, out, maxlen);
	if (Perks_MaxLevel(perk) > 1)
	{
		StrCat(out, maxlen, level >= 3 ? " III" : level == 2 ? " II" : " I");
	}
}

/**
 * The quality of an offer after clearing `wave`, `roll` 0..99. Sooner than in Renown (Strange from
 * wave 4, Unusual from wave 8): most of TF2's missions have 6 to 8 waves.
 */
stock int Perks_OfferQuality(int wave, int roll)
{
	if (wave >= 4 && roll < 12)
	{
		return PERKS_UNUSUAL;
	}
	if (wave >= 2 && roll < (wave >= 4 ? 42 : 25))
	{
		return PERKS_STRANGE;
	}
	return PERKS_UNIQUE;
}

/**
 * Up to PERKS_OFFERS different perks for a player with `levels`, none at its last level and none
 * `excluded`, into `offers`; returns how many. `qualities` and `picks` (any numbers from 0) decide
 * each. A quality with nothing left gives way to the others, Unique first.
 */
stock int Perks_RollOffer(const int[] levels, const bool[] excluded, const int[] qualities, const int[] picks, int[] offers)
{
	int count = 0;
	for (int slot = 0; slot < PERKS_OFFERS; slot++)
	{
		int found = 0;
		int candidates[PERKS_COUNT];
		for (int attempt = -1; attempt <= PERKS_UNUSUAL && found == 0; attempt++)
		{
			int quality = attempt == -1 ? qualities[slot] : attempt;
			for (int perk = 0; perk < PERKS_COUNT; perk++)
			{
				bool taken = excluded[perk] || levels[perk] >= Perks_MaxLevel(perk) || Perks_Quality(perk) != quality;
				for (int other = 0; other < count && !taken; other++)
				{
					taken = offers[other] == perk;
				}
				if (!taken)
				{
					candidates[found++] = perk;
				}
			}
		}
		if (found == 0)
		{
			break;
		}
		offers[count++] = candidates[picks[slot] % found];
	}
	return count;
}

/** The perk in `slot` of an offer does nothing by now (`excluded`), and another one of the offer does something (#3258). */
stock bool Perks_IsWasted(const bool[] excluded, const int[] offers, int count, int slot)
{
	return slot >= 0 && slot < count && excluded[offers[slot]] && Perks_DefaultSlot(excluded, offers, count) != slot;
}

/** The slot of an offer nobody picked from: the first perk that is not `excluded` by now, 0 when all are. */
stock int Perks_DefaultSlot(const bool[] excluded, const int[] offers, int count)
{
	for (int slot = 0; slot < count; slot++)
	{
		if (!excluded[offers[slot]])
		{
			return slot;
		}
	}
	return 0;
}

/** Scale of the damage a player does; the bonuses add up. `big`: a giant or a tank. */
stock float Perks_DamageOut(const int[] levels, bool big)
{
	return 1.0 + 0.08 * float(levels[PERKS_STEADY_AIM]) + 0.35 * float(levels[PERKS_GLASS_CANNON])
		+ (big ? 0.2 * float(levels[PERKS_GIANT_SLAYER]) : 0.0);
}

/** Scale of the damage a player takes. */
stock float Perks_DamageIn(const int[] levels)
{
	return 1.0 - 0.07 * float(levels[PERKS_THICK_SKIN]);
}

stock int Perks_MaxHealth(int maxHealth, const int[] levels)
{
	float scale = 1.0 + 0.1 * float(levels[PERKS_SANDBAG]) - 0.3 * float(levels[PERKS_GLASS_CANNON]);
	int health = RoundToNearest(float(maxHealth) * scale);
	return health < 1 ? 1 : health;
}

/** Phoenix's explosion: Renown's 250, but at least a share of the target's max health. */
stock float Perks_PhoenixDamage(int maxHealth, bool big)
{
	float share = float(maxHealth) * (big ? 0.08 : 0.6);
	return share > 250.0 ? share : 250.0;
}

/** A won wave gives a perk once a run: a team that went back to it (#3012) gets no second one. */
stock bool Perks_WaveGives(int wave, int given)
{
	return wave > 0 && (given & Perks_WithWave(wave, 0)) == 0;
}

/** `given` with `wave` in it. The waves from 31 on have no bit and give every time. */
stock int Perks_WithWave(int wave, int given)
{
	return wave > 0 && wave < 31 ? given | (1 << wave) : given;
}
