// titan-server: pure decisions with no game state. Included by titan-server.sp
// before join.sp, packwarn.sp and fixes.sp, and by tests/test-titan-server.sp, which runs these
// functions inside SourceMod (`bun run game:test:sm`). Needs <sourcemod> first.

#define JOIN_TEAM_RED  2   // TFTeam_Red
#define JOIN_TEAM_BLUE 3   // TFTeam_Blue

#define FIX_SOLID_NONE 0   // SolidType_t SOLID_NONE
#define FIX_EF_NODRAW  32  // EF_NODRAW

/**
 * Should the welcome window open for this client now? Only for a human (no
 * bot, SourceTV or replay) who is alive on RED or BLU with a class (the class
 * menu is done), and once per connection: `shownUserId` is the userid it last
 * opened for in this slot (0 = never). A map change keeps the userid, so the
 * window does not come back on every map; a reconnect gets a new one.
 */
bool Join_ShouldWelcome(bool enabled, bool human, int userId, int shownUserId, int team, int playerClass, bool alive)
{
	return enabled && human && alive && userId > 0 && userId != shownUserId
		&& (team == JOIN_TEAM_RED || team == JOIN_TEAM_BLUE) && playerClass > 0;
}

/**
 * Is this tf_weapon_* lying in the world with nobody holding it? The game makes
 * each loadout weapon at the player's feet and lets the player pick it up; the
 * pickup needs a clear line from the weapon to the player's eyes. A player
 * stuck in a wall, a prop or a building keeps the old weapons, and the new one
 * stays where it was made, for the rest of the map (#39: 231 of them helped
 * fill the edict table in a one-hour soak). Such a weapon has no owner, no
 * holder (m_hOwner), no parent, and is still solid and drawn. A Spy's disguise
 * weapons have no owner either, but are neither solid nor drawn: never matched.
 */
bool Fixes_IsOrphanWeapon(int owner, int holder, int parent, int solidType, int effects)
{
	return owner == -1 && holder == -1 && parent == -1
		&& solidType != FIX_SOLID_NONE && (effects & FIX_EF_NODRAW) == 0;
}

/**
 * Must the team guard (teamguard.sp, #1124) put a player's team number back?
 * Only when the team list the player is on is known (>= 0) and the number the
 * game would use to take the player off a list points at another team.
 */
bool TeamGuard_NeedsRestore(int number, int list)
{
	return list >= 0 && number != list;
}

/**
 * Is a player whose number and remembered list differ already on the list of
 * the team the number names (#1286)? Yes when that team's list holds at least
 * as many players as claim the number: a plugin moved the player between the
 * lists itself (Freak Fortress 2's boss swap with CTeam::AddPlayer), so the
 * remembered list is stale and putting the number back would leave the player
 * on two lists. A raw number write (the Gun Game flip) leaves that list short.
 */
bool TeamGuard_OnNumberList(int claims, int listed)
{
	return listed >= claims;
}

/** What the outdated content line names (packwarn.sp, #1442): the first pack, and how many more there are. */
void PackWarn_Names(const char[] first, int count, char[] buffer, int maxlen)
{
	if (count > 1)
	{
		FormatEx(buffer, maxlen, "%s and %d more", first, count - 1);
		return;
	}
	strcopy(buffer, maxlen, first);
}

/** What a plugin update on disk may do now (staged.sp, #1527). */
enum StagedStep
{
	StagedStep_Wait,      // long maps stay
	StagedStep_RoundEnd,  // the map changes when a round ends
	StagedStep_Now        // no round ended in twice the time: the map changes
};

StagedStep Staged_StepAt(int waited, int limit)
{
	if (waited < limit)
	{
		return StagedStep_Wait;
	}
	return waited < 2 * limit ? StagedStep_RoundEnd : StagedStep_Now;
}

/**
 * The minute mark (10, 5 or 1) to announce before the change without a round
 * end, 0 for none. `warned` is the lowest mark already announced (0 = none).
 * Marks come in order, so a late check still warns before the change.
 */
int Staged_WarnMark(int waited, int limit, int warned)
{
	int left = 2 * limit - waited;
	if (warned == 0)
	{
		return left <= 600 ? 10 : 0;
	}
	if (warned == 10)
	{
		return left <= 300 ? 5 : 0;
	}
	return warned == 5 && left <= 60 ? 1 : 0;
}
