// titan-server: the rules of botstuck.sp without a server (titantf/titan#2301), tested by tests/test-titan-server-botstuck.sp.

#define BOTSTUCK_SECONDS 20.0   // the game calls the bot stuck this long
#define BOTSTUCK_AGAIN 30       // seconds between two moves of one bot
#define BOTSTUCK_NEAR 128.0     // stuck this close to where it spawned: moving it there changes nothing
#define BOTSTUCK_REPEAT 120     // seconds in which the same place counts as the same trouble (#4739)
#define BOTSTUCK_AWAY 1000.0    // a teammate this far from the place gives the bot another way (#4739)

/**
 * Reads the game's log line of a stuck bot:
 *   "Name<12><BOT><Blue>" stuck (position "8764.00 9526.00 192.00") (duration "31.50")
 * False for every other line, and for a player's.
 */
bool BotStuck_Read(const char[] line, int &userid, float &seconds)
{
	int quote = StrContains(line, "\" stuck (position \"");
	if (quote < 1)
	{
		return false;
	}
	int team = quote - 1;
	while (team > 0 && line[team] != '<')
	{
		team--;
	}
	// In front of the team: <userid><BOT>
	if (team < 8 || strncmp(line[team - 5], "<BOT>", 5) != 0 || line[team - 6] != '>')
	{
		return false;
	}
	int id = team - 7;
	while (id > 0 && IsCharNumeric(line[id]))
	{
		id--;
	}
	int duration = StrContains(line[quote], "(duration \"");
	if (line[id] != '<' || duration == -1)
	{
		return false;
	}
	userid = StringToInt(line[id + 1]);
	seconds = StringToFloat(line[quote + duration + 11]);
	return userid > 0;
}

/** Stuck for `seconds`, last moved `since` seconds ago, `distance` from where it spawned. */
bool BotStuck_ShouldMove(float seconds, int since, float distance)
{
	return seconds >= BOTSTUCK_SECONDS && since >= BOTSTUCK_AGAIN && distance > BOTSTUCK_NEAR;
}

/** Freed `since` seconds ago at a place `distance` from here: from its spawn it only walks back to it (#4739). */
bool BotStuck_IsRepeat(int since, float distance)
{
	return since <= BOTSTUCK_REPEAT && distance <= BOTSTUCK_NEAR;
}
