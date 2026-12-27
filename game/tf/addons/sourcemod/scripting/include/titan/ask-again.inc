// When a plugin asks titan.tf again for something it did not get (titantf/titan#2652):
// titan-tf2loadout and titan-robotweapons. Right after a join the site may not know yet
// that the player is here (HTTP 403), so the first waits are short. It never ends: the
// loadout has to come by itself when the site is back. No game state here; tests in
// tests/tf2loadout-late.sp.
#if defined _titan_ask_again_included
 #endinput
#endif
#define _titan_ask_again_included

#define TITAN_ASK_FIRST 5.0
#define TITAN_ASK_MOST  60.0

/** Seconds to wait after `tries` earlier waits: 5, 10, 20, 40, then a minute each time. */
stock float Titan_AskWait(int tries)
{
	if (tries < 0)
	{
		return TITAN_ASK_FIRST;
	}
	return tries >= 4 ? TITAN_ASK_MOST : TITAN_ASK_FIRST * float(1 << tries);
}
