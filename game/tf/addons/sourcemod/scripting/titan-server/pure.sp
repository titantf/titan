// titan-server: pure decisions with no game state. Included by titan-server.sp
// before join.sp, packwarn.sp, joinhelp.sp, fixes.sp, netlimits.sp and voicelines.sp, and by tests/test-titan-server.sp, which runs these
// functions inside SourceMod (`bun run game:test:sm`). Needs <sourcemod> first.

#define JOIN_TEAM_RED  2   // TFTeam_Red
#define JOIN_TEAM_BLUE 3   // TFTeam_Blue

#define FIX_SOLID_NONE 0   // SolidType_t SOLID_NONE
#define FIX_EF_NODRAW  32  // EF_NODRAW

// What TF2 can send at most (netlimits.sp, #1580).
#define NETLIMIT_VELOCITY   3000.0  // m_vInitialVelocity, per axis
#define NETLIMIT_RATE_LOW   -4.0    // m_flPlaybackRate of a viewmodel
#define NETLIMIT_RATE_HIGH  12.0
#define NETLIMIT_AMMO       500     // the ammo a Medic sees of a patient
#define NETLIMIT_EYE_HEIGHT 256.0   // m_vecViewOffset[2]
#define NETLIMIT_PITCH      90.0    // m_angEyeAngles[0], up and down

/** Is this sound, named without "sound/", a voice line (vo/)? voicelines.sp holds the listed ones back (#1579). */
bool Content_IsVoiceLine(const char[] sound)
{
	return strncmp(sound, "vo/", 3, false) == 0;
}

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

/**
 * Shrink a projectile's velocity until every axis fits (netlimits.sp, #1580).
 * All axes shrink alike: the direction stays. False = it fitted already.
 */
bool NetLimits_FitVelocity(float velocity[3])
{
	float largest = 0.0;
	for (int i = 0; i < 3; i++)
	{
		float size = FloatAbs(velocity[i]);
		if (size > largest)
		{
			largest = size;
		}
	}
	if (largest <= NETLIMIT_VELOCITY)
	{
		return false;
	}
	// One unit below the limit: rounding must not end up above it.
	float scale = (NETLIMIT_VELOCITY - 1.0) / largest;
	for (int i = 0; i < 3; i++)
	{
		velocity[i] *= scale;
	}
	return true;
}

/** The nearest animation speed TF2 can send. */
float NetLimits_FitRate(float rate)
{
	if (rate > NETLIMIT_RATE_HIGH)
	{
		return NETLIMIT_RATE_HIGH;
	}
	return rate < NETLIMIT_RATE_LOW ? NETLIMIT_RATE_LOW : rate;
}

/** The same look up or down as -90 to 90: 359 degrees is 1 degree up. */
float NetLimits_FitPitch(float pitch)
{
	if (pitch > 180.0)
	{
		pitch -= 360.0;
	}
	if (pitch > NETLIMIT_PITCH)
	{
		return NETLIMIT_PITCH;
	}
	return pitch < -NETLIMIT_PITCH ? -NETLIMIT_PITCH : pitch;
}

/** More ammo than a Medic can be shown, and still a number the game can remember (uint16)? */
bool NetLimits_HoldsAmmo(int ammo)
{
	return ammo > NETLIMIT_AMMO && ammo <= 65535;
}

#define JOINHELP_LONG_WAIT    60   // seconds: the player waited for the game to load, then left
#define JOINHELP_DOWNLOADED   40   // seconds: a try this long did download, so the next one goes on from there
#define JOINHELP_MESSAGE      128  // the engine's text for a refused player

/** Why a player was gone before they entered the game (joinhelp.sp, #1584). */
enum JoinDrop
{
	JoinDrop_DownloadOff,  // no map, and their game blocks downloads
	JoinDrop_MapMissing,   // no map
	JoinDrop_MapDiffers,   // their file of this map is another one than ours
	JoinDrop_TimedOut,     // their game went silent
	JoinDrop_LongWait,     // left by themselves after a long download or load
	JoinDrop_Left,         // left by themselves soon
	JoinDrop_Other
};

/** `allow` and `filter` are cl_allowdownload and cl_downloadfilter, "?" when not known. */
JoinDrop JoinHelp_Why(const char[] reason, const char[] allow, const char[] filter, int seconds)
{
	if (StrContains(reason, "Map is missing", false) != -1)
	{
		return StrEqual(allow, "0") || StrEqual(filter, "none", false) ? JoinDrop_DownloadOff : JoinDrop_MapMissing;
	}
	if (StrContains(reason, "map differs", false) != -1)
	{
		return JoinDrop_MapDiffers;
	}
	if (StrContains(reason, "timed out", false) != -1)
	{
		return JoinDrop_TimedOut;
	}
	if (StrContains(reason, "Disconnect by user", false) != -1)
	{
		return seconds >= JOINHELP_LONG_WAIT ? JoinDrop_LongWait : JoinDrop_Left;
	}
	return JoinDrop_Other;
}

/** The word after `why=` in the [Join] line. */
void JoinHelp_Label(JoinDrop why, char[] buffer, int maxlen)
{
	switch (why)
	{
		case JoinDrop_DownloadOff:
		{
			strcopy(buffer, maxlen, "download_off");
		}
		case JoinDrop_MapMissing:
		{
			strcopy(buffer, maxlen, "map_missing");
		}
		case JoinDrop_MapDiffers:
		{
			strcopy(buffer, maxlen, "map_differs");
		}
		case JoinDrop_TimedOut:
		{
			strcopy(buffer, maxlen, "timed_out");
		}
		case JoinDrop_LongWait:
		{
			strcopy(buffer, maxlen, "long_wait");
		}
		case JoinDrop_Left:
		{
			strcopy(buffer, maxlen, "left");
		}
		default:
		{
			strcopy(buffer, maxlen, "other");
		}
	}
}

/**
 * Will the same player's next try on this map fail the same way? Yes when
 * their file is another one (TF2 never replaces it) or downloads are off. With
 * the map missing it depends on the time: of the tries that ended within 40 s,
 * 15 of 17 failed again (TF2 seems not to ask again for a file it gave up on);
 * after a longer one the map was there on the next try (#1584).
 */
bool JoinHelp_FailsAgain(JoinDrop why, int seconds)
{
	return why == JoinDrop_DownloadOff || why == JoinDrop_MapDiffers
		|| (why == JoinDrop_MapMissing && seconds < JOINHELP_DOWNLOADED);
}

/** What that player reads instead of the same failure. Fits JOINHELP_MESSAGE for a map name of up to 28 letters (our longest: 27). */
void JoinHelp_Message(JoinDrop why, const char[] map, char[] buffer, int maxlen)
{
	switch (why)
	{
		case JoinDrop_MapDiffers:
		{
			FormatEx(buffer, maxlen, "Your %s.bsp differs from ours. Delete it in tf/maps and tf/download/maps. titan.tf/help/article/27", map);
		}
		case JoinDrop_DownloadOff:
		{
			strcopy(buffer, maxlen, "Your TF2 blocks map downloads. Options > Multiplayer: Allow all custom files. Then restart TF2. Help: titan.tf/help/article/27");
		}
		default:
		{
			strcopy(buffer, maxlen, "TF2 did not get this map. Options > Multiplayer: Allow all custom files. Then restart TF2. Help: titan.tf/help/article/27");
		}
	}
}
