// titan-server: how many maps the stock map vote takes on a boosted server (nominations.sp,
// titantf/titan#6311), without the server. Tested in tests/test-titan-server-nominations.sp.

/** The value from the server's own config: `now`, unless that is what was `set` here on top of `base`. */
int Nominations_Base(int now, int set, int base)
{
	return set > 0 && now == set ? base : now;
}
