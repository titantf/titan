// titan-players: the words of the party menus (#2202). No game calls here, so
// tests/players-party.sp can include it.

#define PARTY_NAME_LEN 64
#define PARTY_TITLE_LEN 96
#define PARTY_ROW_LEN 160
/** What a party can play, as the API names it: "mission:mvm_decoy/mvm_decoy_advanced2". */
#define PARTY_TARGET_LEN 304

/** What a member's row says after their name: "ready, here". `server` is where they play, "" for nowhere. */
stock void Party_MemberNote(char[] out, int maxlen, bool ready, bool away, bool here, const char[] server)
{
	strcopy(out, maxlen, ready ? "ready" : "not ready");
	if (here)
	{
		StrCat(out, maxlen, ", here");
	}
	else if (away)
	{
		StrCat(out, maxlen, ", away");
	}
	else if (server[0] != '\0')
	{
		StrCat(out, maxlen, ", playing");
	}
}

/** "2 minutes" or "40 seconds": how long a server keeps the place. */
stock void Party_Left(char[] out, int maxlen, int seconds)
{
	if (seconds >= 60)
	{
		int minutes = (seconds + 30) / 60;
		FormatEx(out, maxlen, "%d %s", minutes, minutes == 1 ? "minute" : "minutes");
		return;
	}
	if (seconds < 0)
	{
		seconds = 0;
	}
	FormatEx(out, maxlen, "%d %s", seconds, seconds == 1 ? "second" : "seconds");
}

/** How many want to play something: "3/6", or "8" when there are enough. */
stock void Party_Count(char[] out, int maxlen, int count, int needed)
{
	if (count < needed)
	{
		FormatEx(out, maxlen, "%d/%d", count, needed);
		return;
	}
	FormatEx(out, maxlen, "%d", count);
}

/** What the player has to do with a row already, from the API's `on`; "" for nothing. */
stock void Party_On(char[] out, int maxlen, const char[] on)
{
	if (StrEqual(on, "pick"))
	{
		strcopy(out, maxlen, "You are on the list.");
	}
	else if (StrEqual(on, "party"))
	{
		strcopy(out, maxlen, "Your party plays this.");
	}
	else if (StrEqual(on, "queue"))
	{
		strcopy(out, maxlen, "You are in the queue for this.");
	}
	else if (StrEqual(on, "challenge"))
	{
		strcopy(out, maxlen, "You wait for a server with this.");
	}
	else if (StrEqual(on, "playing"))
	{
		strcopy(out, maxlen, "You play this now.");
	}
	else
	{
		out[0] = '\0';
	}
}

/** The row that takes the player into a party: "Join a party (2/6)". */
stock void Party_JoinRow(char[] out, int maxlen, bool asks, int count, int size)
{
	FormatEx(out, maxlen, "%s (%d/%d)", asks ? "Ask to join a party" : "Join a party", count, size);
}
