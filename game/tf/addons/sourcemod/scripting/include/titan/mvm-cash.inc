// MvM money a player collected, as TF2 counts it on its own scoreboard. A Sniper's rifle, bow and bleed
// kills pay out at once and leave a red pack that is worth nothing: `mvm_pickup_currency` says nothing about
// the Sniper, and names whoever walks over the red pack. TF2's count has both right.
// It is up to a second old, and starts from 0 with every try of a wave.
#if defined _titan_mvm_cash_included
 #endinput
#endif
#define _titan_mvm_cash_included

#include <sdktools>

/** Pure rule (tests/test-titan-mvm-wave-stats.sp): what came in since the last look. `seen`: the count then, -1 before the first. */
stock int Titan_MvmCashSince(int &seen, int now)
{
	int before = seen;
	seen = now;
	if (before == -1)
	{
		return 0;
	}
	return now < before ? now : now - before; // below it: TF2 started again from 0
}

/** The money `client`, who is in the game, collected since the last look. */
stock int Titan_MvmCashNew(int client, int &seen)
{
	int resource = GetPlayerResourceEntity();
	if (resource == -1 || !HasEntProp(resource, Prop_Send, "m_iCurrencyCollected"))
	{
		return 0;
	}
	return Titan_MvmCashSince(seen, GetEntProp(resource, Prop_Send, "m_iCurrencyCollected", _, client));
}
