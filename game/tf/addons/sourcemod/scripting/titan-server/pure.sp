// titan-server: pure decisions with no game state. Included by titan-server.sp
// before heartbeat.sp, join.sp, packwarn.sp, joinhelp.sp, fixes.sp, netlimits.sp and voicelines.sp, and by tests/test-titan-server.sp, which runs these
// functions inside SourceMod (`bun run game:test:sm`). Needs <sourcemod> first.

#define JOIN_TEAM_RED  2   // TFTeam_Red
#define JOIN_TEAM_BLUE 3   // TFTeam_Blue

#define FIX_SOLID_NONE 0   // SolidType_t SOLID_NONE
#define FIX_EF_NODRAW  32  // EF_NODRAW
#define FIX_ROUND_PREROUND 3   // RoundState_Preround
#define FIX_ROUND_RUNNING  4   // RoundState_RoundRunning
#define FIX_ROUND_BETWEEN  10  // RoundState_BetweenRounds

// What TF2 can send at most (netlimits.sp, #1580).
#define NETLIMIT_VELOCITY   3000.0  // m_vInitialVelocity, per axis
#define NETLIMIT_RATE_LOW   -4.0    // m_flPlaybackRate of a viewmodel
#define NETLIMIT_RATE_HIGH  12.0
#define NETLIMIT_AMMO       500     // the ammo a Medic sees of a patient
#define NETLIMIT_AMMO_HOLD  0.5     // seconds the next send stays away, renewed with every command
#define NETLIMIT_EYE_HEIGHT 256.0   // m_vecViewOffset[2]
#define NETLIMIT_PITCH      90.0    // m_angEyeAngles[0], up and down

// When the bot with the name of the Steam bot joins the idle server (idle-name.sp, #1332).
#define IDLE_NAME_RETRY      30  // seconds before it is added again when it did not show up
#define IDLE_NAME_SLOTS_JOIN 4   // free slots it needs
#define IDLE_NAME_BOTS_MAX   8   // bots of the match, idle.sp: it takes the place of one

/**
 * May the named bot be added now? Never a second one, and never while the server has more bots than the match
 * holds: whatever goes wrong with finding it again, bots cannot fill the server (#1864).
 */
bool IdleName_CanJoin(bool here, int bots, int slots, int sinceAdded)
{
	return !here && bots <= IDLE_NAME_BOTS_MAX && slots >= IDLE_NAME_SLOTS_JOIN && sinceAdded >= IDLE_NAME_RETRY;
}

/**
 * The account number of a SteamID64, 0 when it is none. It is the low 32 bits, and cells wrap at 32 bits.
 */
int SteamId64_Account(const char[] id)
{
	if (strlen(id) != 17 || strncmp(id, "7656119", 7) != 0)
	{
		return 0;
	}
	int account;
	for (int i = 0; id[i] != '\0'; i++)
	{
		if (!IsCharNumeric(id[i]))
		{
			return 0;
		}
		account = account * 10 + (id[i] - '0');
	}
	return account;
}

#define FARM_TARGET_TRUST 15 // seconds an answer of the website counts, and the wait for the first one

/** May the farm target stay (#1950)? `answered`: seconds since the website said `wanted`, -1 = not since it joined. */
bool FarmTarget_MayStay(bool wanted, int answered, int joined)
{
	return answered < 0 ? joined < FARM_TARGET_TRUST : wanted && answered < FARM_TARGET_TRUST;
}

/**
 * Are there slots for the farm target? `left` are the free ones while it is here, and the last `kept` are for
 * Titan+ and staff. It leaves one before players run out, and stays only when there are more than that. With none
 * kept it still leaves the last one free, or a player meets a full server before it is gone.
 */
bool FarmTarget_HasRoom(bool stands, int left, int kept)
{
	return left > (kept > 1 ? kept : 1) + (stands ? 0 : 2);
}

/**
 * Reads "<unix time> clean" or "<unix time> crash", how the last server process
 * ended (game/server/crash-capture.sh, #412). False, and `at` 0, for anything else.
 */
bool Process_ParseExit(const char[] line, int &at, bool &clean)
{
	char parts[3][16];
	at = 0;
	clean = false;
	if (ExplodeString(line, " ", parts, sizeof(parts), sizeof(parts[])) != 2)
	{
		return false;
	}
	TrimString(parts[1]);
	clean = StrEqual(parts[1], "clean");
	int time;
	if ((!clean && !StrEqual(parts[1], "crash"))
		|| StringToIntEx(parts[0], time) != strlen(parts[0]) || time <= 0)
	{
		clean = false;
		return false;
	}
	at = time;
	return true;
}

/**
 * Seconds a process has run: `stat` is its /proc/<pid>/stat, whose field 22 is
 * its start in 1/100 s after the machine's, and `machine` is /proc/uptime. -1
 * when either is not understood.
 */
int Process_Uptime(const char[] stat, const char[] machine)
{
	// Field 2 is the name in brackets, which can hold spaces: count from its end.
	int pos = FindCharInString(stat, ')', true);
	if (pos == -1 || !IsCharNumeric(machine[0]))
	{
		return -1;
	}
	for (int field = 2; field < 22; field++)
	{
		int space = FindCharInString(stat[pos], ' ');
		if (space == -1)
		{
			return -1;
		}
		pos += space + 1;
	}
	char start[24];
	if (!IsCharNumeric(stat[pos]) || SplitString(stat[pos], " ", start, sizeof(start)) == -1)
	{
		return -1;
	}
	// Without the last two digits it is whole seconds, which always fit a cell.
	int digits = strlen(start) - 2;
	start[digits > 0 ? digits : 0] = '\0';
	int seconds = StringToInt(machine) - StringToInt(start);
	return seconds > 0 ? seconds : 0;
}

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

/** Is a Mann vs. Machine wave on? The welcome page is never opened over one (#3423). */
bool Join_WaveRuns(bool mvm, int roundState)
{
	return mvm && roundState == FIX_ROUND_RUNNING;
}

/** The team every player must join, from mp_humans_must_join_team ("red", "blue"), or 0 for any. */
int Join_ForcedTeam(const char[] value)
{
	if (StrEqual(value, "red", false))
	{
		return JOIN_TEAM_RED;
	}
	return StrEqual(value, "blue", false) ? JOIN_TEAM_BLUE : 0;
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
 * May !fix switch a player's class now? Only while nobody fights: before a
 * round starts and, in MvM, also between waves (there the setup before a wave
 * is RoundState_BetweenRounds, not Preround).
 */
bool Fixes_RoundAllows(int roundState, bool mvm)
{
	return roundState == FIX_ROUND_PREROUND || (mvm && roundState == FIX_ROUND_BETWEEN);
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

/** No live launcher, or no recent report: nothing is known about the player's packs. */
#define PACKS_NO_REPORT -1

/** What an answer about a player's content packs asks for (packwarn.sp, #1442). */
enum PackStep
{
	PackStep_None,    // nothing is known, or the player was told already
	PackStep_Current, // up to date: only the log hears of it
	PackStep_Warn,    // custom content off, and the chat line
	PackStep_On       // custom content on again
};

/** `outdated`: packs this map uses that are outdated, or PACKS_NO_REPORT. */
PackStep PackWarn_Step(int outdated, bool off, bool warned)
{
	if (outdated > 0)
	{
		return warned ? PackStep_None : PackStep_Warn;
	}
	if (off)
	{
		return PackStep_On;
	}
	return outdated == 0 ? PackStep_Current : PackStep_None;
}

/**
 * The file of a sound as the download list names it (contentoff.sp, #1442):
 * without the characters in front that tell the engine how to play it.
 */
void ContentOff_SoundPath(const char[] sample, char[] buffer, int maxlen)
{
	int start = 0;
	while (sample[start] != '\0' && FindCharInString("*#@><^)(}$!?&~+%", sample[start]) != -1)
	{
		start++;
	}
	FormatEx(buffer, maxlen, "sound/%s", sample[start]);
	ReplaceString(buffer, maxlen, "\\", "/");
}

/** A TF2 update waits for an MvM run this long after its deadline, then for the end of the wave at most until _MAX. */
#define TF2UPDATE_RUN_WAIT 10800
#define TF2UPDATE_RUN_MAX 14400

/** Whether the restart for a TF2 update waits for the MvM run on this map (tf2update.sp). `overdue`: seconds since the deadline. */
bool Tf2Update_RunHolds(bool run, bool wave, int overdue)
{
	if (!run || overdue >= TF2UPDATE_RUN_MAX)
	{
		return false;
	}
	return wave || overdue < TF2UPDATE_RUN_WAIT;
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

/** More ammo than a Medic can be shown (500)? TF2 shows the clip of a weapon that has one, else its ammo pool. */
bool NetLimits_AmmoTooHigh(bool usesClip, int clip, int pool)
{
	return (usesClip ? clip : pool) > NETLIMIT_AMMO;
}

/** The digits of the colour tag `text` starts with: 6 for {#RRGGBB}, 8 for {#RRGGBBAA}, 0 for anything else (broadcast.sp, #1714). */
int Broadcast_HexDigits(const char[] text)
{
	if (text[0] != '{' || text[1] != '#')
	{
		return 0;
	}
	int digits = 0;
	while (digits < 9)
	{
		int c = CharToLower(text[digits + 2]);
		if ((c < '0' || c > '9') && (c < 'a' || c > 'f'))
		{
			break;
		}
		digits++;
	}
	return (digits == 6 || digits == 8) && text[digits + 2] == '}' ? digits : 0;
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
	// "Bad map": the file is there, but their game cannot read it (#2286).
	if (StrContains(reason, "map differs", false) != -1 || StrContains(reason, "Bad map", false) != -1)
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

/** Does the next try get the second download address (#1690)? Not when their game blocks downloads, and only one time: after that the text helps more. */
bool JoinHelp_TriesMirror(JoinDrop why, bool fromMirror)
{
	return why == JoinDrop_MapMissing && !fromMirror;
}

/** A number made from an address (FNV-1a), so that the kept list of #1690 holds no address. */
void JoinHelp_AddressKey(const char[] ip, char[] key, int maxlen)
{
	int hash = 0x811C9DC5;
	for (int i = 0; ip[i] != '\0'; i++)
	{
		hash = (hash ^ ip[i]) * 0x01000193;
	}
	FormatEx(key, maxlen, "%08x", hash);
}

/** What that player reads instead of the same failure. Fits JOINHELP_MESSAGE for a map name of up to 28 letters (our longest: 27). */
void JoinHelp_Message(JoinDrop why, const char[] map, char[] buffer, int maxlen)
{
	switch (why)
	{
		case JoinDrop_MapDiffers:
		{
			FormatEx(buffer, maxlen, "Your %s.bsp differs from ours. Delete it in tf/maps and tf/download/maps. titan.tf/missing-map", map);
		}
		case JoinDrop_DownloadOff:
		{
			strcopy(buffer, maxlen, "Your TF2 blocks map downloads. Options > Multiplayer: Allow all custom files. Then restart TF2. Help: titan.tf/missing-map");
		}
		default:
		{
			strcopy(buffer, maxlen, "TF2 did not get this map. Options > Multiplayer: Allow all custom files. Then restart TF2. Help: titan.tf/missing-map");
		}
	}
}

/** Is an event's door (door.sp) on: only signed-up players can join. */
bool Door_IsOn(int now, int from, int until)
{
	return from > 0 && now >= from && now < until;
}

/** Whole minutes from `now` to `until`, rounded up; 0 when it has passed. */
int Door_MinutesLeft(int now, int until)
{
	return until > now ? (until - now + 59) / 60 : 0;
}
