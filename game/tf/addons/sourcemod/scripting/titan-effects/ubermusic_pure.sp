// titan-effects: the rule of ubermusic.sp that needs no player (tests/test-titan-effects.sp).

/** Seconds that a track counts as playing: the length of the longest usual track. */
#define UBERMUSIC_LENGTH 15.0
/** Units from which a listener cannot hear a Medic's track any more (sound level "normal"). */
#define UBERMUSIC_RANGE 2000.0

/**
 * Whether a new charge's track goes to a listener. The newest one replaces what
 * they hear (#4326), except that a Medic too far away to be heard does not cut
 * off the track of another Medic. `since` = seconds since the track they hear
 * began, below 0 for none.
 */
bool UberMusic_Takes(bool sameMedic, float since, float distance)
{
	if (sameMedic || since < 0.0 || since >= UBERMUSIC_LENGTH)
	{
		return true;
	}
	return distance <= UBERMUSIC_RANGE;
}
