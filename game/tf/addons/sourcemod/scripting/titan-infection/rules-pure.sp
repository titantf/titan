// titan-infection: the rules of both modes without the game (tests/test-titan-infection.sp). Numbers are explained in
// docs/game/INFECTION.md.

enum InfectionKind
{
	InfectionKind_None = 0,
	InfectionKind_Infection, // #378: zombies, humans and scientists
	InfectionKind_Escape,    // #336: robots and humans, a way out at the end
}

enum InfectionRole
{
	InfectionRole_None = 0,
	InfectionRole_Human,
	InfectionRole_Scientist, // a human who can pick up samples
	InfectionRole_Infected,
}

/** Who won, or None while the round goes on. */
enum InfectionSide
{
	InfectionSide_None = 0,
	InfectionSide_Humans,
	InfectionSide_Infected,
}

#define RULES_MIN_PLAYERS 4
#define RULES_SAFE_RADIUS 220.0 // of the way out
#define RULES_SAFE_HEIGHT 160.0
#define RULES_CLASSES 10

// By TFClassType: none, scout, sniper, soldier, demoman, medic, heavy, pyro, spy, engineer.
static const float s_flClassSpeed[RULES_CLASSES] = { 300.0, 400.0, 300.0, 240.0, 280.0, 320.0, 230.0, 300.0, 320.0, 300.0 };
static const int s_iClassHealth[RULES_CLASSES] = { 125, 125, 125, 200, 175, 150, 300, 175, 125, 125 };
static const char s_sClassVoice[RULES_CLASSES][] = { "", "scout", "sniper", "soldier", "demoman", "medic", "heavy", "pyro", "spy", "engineer" };

/** The mode of a command word, None for any other word. */
InfectionKind Rules_ParseKind(const char[] word)
{
	if (StrEqual(word, "infection", false))
	{
		return InfectionKind_Infection;
	}
	return StrEqual(word, "escape", false) ? InfectionKind_Escape : InfectionKind_None;
}

/** The first infected of a round: one for every `ratio` players, and at least one human is left. */
int Rules_FirstInfected(int players, int ratio)
{
	if (players < 2)
	{
		return 0;
	}
	int count = ratio < 1 ? 1 : (players + ratio - 1) / ratio;
	return count > players - 1 ? players - 1 : count;
}

/**
 * Must a player be made an infected where he stands? Whoever changes teams spawns again and gets the look and the bare
 * melee weapon with that. A player who `joined` the round on the team of the infected (`onTeam`) stays as he spawned.
 */
bool Rules_ArmsInPlace(bool joined, InfectionRole role, bool onTeam)
{
	return joined && role == InfectionRole_Infected && onTeam;
}

/** Scientists among this many living humans: one for every six, one to four. */
int Rules_Scientists(int humans)
{
	if (humans < 1)
	{
		return 0;
	}
	int count = (humans + 5) / 6;
	return count > 4 ? 4 : count;
}

/** Samples a vaccine takes, by the players at the start of the round: four to eight. */
int Rules_SamplesNeeded(int players)
{
	int count = 3 + players / 4;
	if (count < 4)
	{
		return 4;
	}
	return count > 8 ? 8 : count;
}

/** What to multiply the speed of a class by to reach `target`, within what still feels like the class. */
float Rules_SpeedMult(int class, float target)
{
	float mult = target / s_flClassSpeed[Rules_Class(class)];
	if (mult < 0.75)
	{
		return 0.75;
	}
	return mult > 1.45 ? 1.45 : mult;
}

int Rules_ClassHealth(int class)
{
	return s_iClassHealth[Rules_Class(class)];
}

int Rules_Class(int class)
{
	return class > 0 && class < RULES_CLASSES ? class : 0;
}

/**
 * Has somebody won? Nobody left: the infected. Infection: the finished vaccine wins for the humans, the clock for the
 * infected. Escape: at the end of the clock the humans win when one of them stands at the way out; without a way out
 * (no place for it on this map) being alive is enough.
 */
InfectionSide Rules_Judge(InfectionKind kind, int humans, int timeLeft, int samples, int needed, bool evac, int safe)
{
	if (humans < 1)
	{
		return InfectionSide_Infected;
	}
	if (kind == InfectionKind_Infection && samples >= needed)
	{
		return InfectionSide_Humans;
	}
	if (timeLeft > 0)
	{
		return InfectionSide_None;
	}
	if (kind == InfectionKind_Infection || (evac && safe < 1))
	{
		return InfectionSide_Infected;
	}
	return InfectionSide_Humans;
}

/** Maps the modes are made for: two teams with a base each. The rest (arena, MvM, trade, jump) is refused. */
bool Rules_MapOk(const char[] map)
{
	static const char prefixes[][] = { "koth_", "cp_", "pl_", "plr_", "ctf_", "sd_", "zm_", "zom_", "ze_" };
	for (int i = 0; i < sizeof(prefixes); i++)
	{
		if (strncmp(map, prefixes[i], strlen(prefixes[i]), false) == 0)
		{
			return true;
		}
	}
	return false;
}

/** Modes of titan-modes that are plain TF2 underneath; "" is a map without a mode of its own. */
bool Rules_ModeOk(const char[] id)
{
	return id[0] == '\0' || StrEqual(id, "halloween") || StrEqual(id, "winter");
}

/** Is `pos` at the way out `at`? */
bool Rules_AtEvac(const float pos[3], const float at[3])
{
	float dx = pos[0] - at[0], dy = pos[1] - at[1], dz = pos[2] - at[2];
	return dx * dx + dy * dy <= RULES_SAFE_RADIUS * RULES_SAFE_RADIUS && dz > -RULES_SAFE_HEIGHT && dz < RULES_SAFE_HEIGHT;
}

/** "5:07". */
void Rules_Clock(int seconds, char[] out, int maxlen)
{
	int left = seconds < 0 ? 0 : seconds;
	FormatEx(out, maxlen, "%d:%02d", left / 60, left % 60);
}

/**
 * The robot's version of a class's voice line: "vo/heavy_battlecry01.mp3" is
 * "vo/mvm/norm/heavy_mvm_battlecry01.mp3". False when the line is not one of the class's own.
 */
bool Rules_RobotVoice(const char[] sample, int class, char[] out, int maxlen)
{
	int index = Rules_Class(class);
	char start[24];
	int length = FormatEx(start, sizeof(start), "vo/%s_", s_sClassVoice[index]);
	if (index == 0 || strncmp(sample, start, length, false) != 0)
	{
		return false;
	}
	FormatEx(out, maxlen, "vo/mvm/norm/%s_mvm_%s", s_sClassVoice[index], sample[length]);
	return true;
}
