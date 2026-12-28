// titan-dodgeball: who and what counts for the skill rating. No game state, so
// tests/test-titan-dodgeball.sp runs it inside SourceMod.

/** Below this many players in the round no kill changes the skill rating (the server refuses it too). */
#define DB_MIN_PLAYERS 4

/**
 * Players in the round: humans on RED (2) or BLU (3), dead or alive. Somebody
 * who watches, was moved to the spectators for being AFK or hasn't picked a
 * team yet doesn't play (#3248).
 */
int Db_CountPlayers(const bool[] human, const int[] team, int slots)
{
	int count = 0;
	for (int i = 0; i < slots; i++)
	{
		if (human[i] && (team[i] == 2 || team[i] == 3))
		{
			count++;
		}
	}
	return count;
}

/** Do kills change the skill rating in a round with this many players? */
bool Db_IsRated(int players)
{
	return players >= DB_MIN_PLAYERS;
}

/**
 * Was it a rocket that killed? `inflictor` is the class of the entity that did the damage. A Nuke or a Thanos
 * Snap kills in the name of its user too, and that is no dodgeball kill (#3899).
 */
bool Db_IsRocket(const char[] inflictor)
{
	return StrEqual(inflictor, "tf_projectile_rocket") || StrEqual(inflictor, "tf_projectile_sentryrocket");
}

/** Somebody sent this rocket back and left the server before it hit: the kill line names no killer then. */
bool Db_SenderLeft(bool attackerInGame, int deflections)
{
	return !attackerInGame && deflections > 0;
}

/**
 * The HUD line after a rated kill, with what the rating really changed by: "+24 (1624 SR)", "-8 (1592 SR)".
 * A rating at its end (0 or the maximum) doesn't move: "0 SR".
 */
void Db_SrLine(char[] out, int maxlen, int before, int after)
{
	if (before == after)
	{
		Format(out, maxlen, "%d SR", after);
		return;
	}
	Format(out, maxlen, "%s%d (%d SR)", after > before ? "+" : "", after - before, after);
}
