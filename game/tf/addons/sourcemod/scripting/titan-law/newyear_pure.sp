// titan-law: who counts for a New Year midnight, the pure part of newyear.sp
// (#1684). Included by titan-law.sp and tests/test-titan-seasonal.sp.

#define NYLAW_JOIN    240 // seconds after midnight a player may still come in
#define NYLAW_SEND    600 // and until when it is sent
#define NYLAW_LOOKS   2

/**
 * `userid` in a slot still needs a look: not sent, and not come too late. Asked
 * first, as a look reads the whole contract list.
 */
bool NewYearLaw_Wants(int userid, int since, int owner)
{
	return owner != -userid && (owner == userid || since <= NYLAW_JOIN);
}

/**
 * One look at `userid` in a slot, `since` seconds after midnight; `ready`: the
 * contract is loaded. Returns true when it is to be sent now, once for a userid.
 * `owner` starts at 0 for every midnight.
 */
bool NewYearLaw_Step(int userid, int since, bool ready, int &owner, int &looks)
{
	if (!NewYearLaw_Wants(userid, since, owner))
	{
		return false;
	}
	if (owner != userid)
	{
		owner = userid;
		looks = 0;
	}
	looks = ready ? looks + 1 : 0;
	if (looks < NYLAW_LOOKS)
	{
		return false;
	}
	owner = -userid;
	return true;
}
