// titan-mvm: the pure rules of the run modifiers (#883, mods.sp): their names, the
// yes/no vote, the Bloodlust heal, which damage Glass Cannon scales and when RED's respawns are
// held. No game state here, so tests/test-titan-mvm-mods.sp can run them.

#define MODS_GLASS 0         // Glass Cannon
#define MODS_GRAVITY 1       // Low Gravity
#define MODS_BLOODLUST 2     // Bloodlust
#define MODS_HARDCORE 3      // Hardcore
#define MODS_NO_RESPAWNS 4   // No Respawns
#define MODS_COUNT 5

#define MODS_RESPAWN_LOCK 99999.0   // RED's respawn wave time while respawns are held

/** The menu and chat name of a modifier, "" for none. */
stock void Mods_Name(int mod, char[] out, int maxlen)
{
	switch (mod)
	{
		case MODS_GLASS: strcopy(out, maxlen, "Glass Cannon");
		case MODS_GRAVITY: strcopy(out, maxlen, "Low Gravity");
		case MODS_BLOODLUST: strcopy(out, maxlen, "Bloodlust");
		case MODS_HARDCORE: strcopy(out, maxlen, "Hardcore");
		case MODS_NO_RESPAWNS: strcopy(out, maxlen, "No Respawns");
		default: out[0] = '\0';
	}
}

/** The modifier of a command word ("glass", "gravity", "bloodlust", "hardcore", "norespawns"), -1 for none. */
stock int Mods_IdOf(const char[] word)
{
	if (StrEqual(word, "glass", false) || StrEqual(word, "glasscannon", false))
	{
		return MODS_GLASS;
	}
	if (StrEqual(word, "gravity", false) || StrEqual(word, "lowgravity", false))
	{
		return MODS_GRAVITY;
	}
	if (StrEqual(word, "bloodlust", false))
	{
		return MODS_BLOODLUST;
	}
	if (StrEqual(word, "hardcore", false))
	{
		return MODS_HARDCORE;
	}
	if (StrEqual(word, "norespawns", false) || StrEqual(word, "norespawn", false))
	{
		return MODS_NO_RESPAWNS;
	}
	return -1;
}

/** `bits` has the modifier on. */
stock bool Mods_BitOn(int bits, int mod)
{
	return mod >= 0 && mod < MODS_COUNT && (bits & (1 << mod)) != 0;
}

/** `bits` with the modifier turned on or off. */
stock int Mods_With(int bits, int mod, bool on)
{
	if (mod < 0 || mod >= MODS_COUNT)
	{
		return bits;
	}
	return on ? (bits | (1 << mod)) : (bits & ~(1 << mod));
}

/** Yes votes of a two-item vote (Yes first): `votes` are the winner's, `total` all votes cast. */
stock int Mods_YesVotes(int winner, int votes, int total)
{
	return winner == 0 ? votes : total - votes;
}

/** More than `needed` (a share) of every defender who could vote said yes; not voting is a no. */
stock bool Mods_VotePasses(int yes, int voters, float needed)
{
	return voters > 0 && float(yes) / float(voters) > needed;
}

/**
 * Bloodlust: the health after a kill, `percent` of the max health more, never over the max.
 * A percent, not Renown's flat 40, so it still matters at titan's x1000 health.
 */
stock int Mods_BloodlustHealth(int health, int maxHealth, float percent)
{
	if (maxHealth <= 0 || health >= maxHealth || percent <= 0.0)
	{
		return health;
	}
	int heal = RoundToCeil(float(maxHealth) * percent / 100.0);
	int healed = health + (heal < 1 ? 1 : heal);
	return healed > maxHealth ? maxHealth : healed;
}

/**
 * Glass Cannon scales this hit: a defender hitting a robot or a tank (`victimRobot`), or a robot
 * hitting a defender (`victimDefender`). Self damage and robot on robot hits stay.
 */
stock bool Mods_GlassScales(bool attackerDefender, bool attackerRobot, bool victimRobot, bool victimDefender, bool self)
{
	if (self)
	{
		return false;
	}
	return (attackerDefender && victimRobot) || (attackerRobot && victimDefender);
}

/** RED's respawns are held: Hardcore while a wave runs, No Respawns all the time. */
stock bool Mods_HoldsRespawns(int bits, bool waveRunning)
{
	return (Mods_BitOn(bits, MODS_HARDCORE) && waveRunning) || Mods_BitOn(bits, MODS_NO_RESPAWNS);
}

/** A client command that TF2 answers with a respawn of the dead: a buyback, and between two waves a class pick (#3604). */
stock bool Mods_CommandRespawns(const char[] command, bool betweenWaves)
{
	return StrEqual(command, "td_buyback", false) || (betweenWaves && StrEqual(command, "joinclass", false));
}

/** Every defender is down: at least one is on RED and none is alive. */
stock bool Mods_Wiped(int defenders, int alive)
{
	return defenders > 0 && alive == 0;
}

/** The mission started over or changed: a lower wave than the highest seen, or another popfile. */
stock bool Mods_MissionChanged(int wave, int highestWave, const char[] popfile, const char[] startPopfile)
{
	return wave < highestWave || !StrEqual(popfile, startPopfile, false);
}
