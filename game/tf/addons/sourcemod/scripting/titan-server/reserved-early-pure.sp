// titan-server: may a player who still loads the map have a slot (titantf/titan#4870)? No game state here: tests/test-titan-server-reserved.sp
// tests it. Used by reserved.sp.

/** Seconds between two looks for the live role of a player whose map still loads. */
#define RESERVED_EARLY_SECONDS 1.0

enum ReservedEarly
{
	ReservedEarly_Wait = 0, // their live role is not here yet: look again
	ReservedEarly_Stop,     // the check at the end of the load decides
	ReservedEarly_Refuse    // no slot for them
}

/**
 * `loaded`: the live answer of the website came. `live`: their role is in it. `room`: a slot anyone may take is free.
 * The first answer is often without a role: the website does not know the player's session yet (NOT_PRESENT, #4174).
 * The next one brings it, so that is no reason to stop.
 */
ReservedEarly Reserved_EarlyAnswer(bool loaded, bool live, bool member, bool room)
{
	if (!loaded || !live)
	{
		return ReservedEarly_Wait;
	}
	return !member && !room ? ReservedEarly_Refuse : ReservedEarly_Stop;
}

/** Titan+ (t), staff (a, b or root) or any website staff role, from `roles.siteRole` and `roles.flags`. */
bool Reserved_IsMemberRole(const char[] siteRole, const char[] flags)
{
	if (siteRole[0] != '\0' && !StrEqual(siteRole, "user"))
	{
		return true;
	}
	for (int i = 0; flags[i] != '\0'; i++)
	{
		if (flags[i] == 't' || flags[i] == 'a' || flags[i] == 'b' || flags[i] == 'z')
		{
			return true;
		}
	}
	return false;
}
