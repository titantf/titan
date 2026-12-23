// Letting go of a weapon found in the fight (titantf/titan#1468): the pure
// rules of titan/letgo. No game state here; tests in
// tests/test-titan-robotweapons.sp.
#if defined _titan_letgo_rules_included
 #endinput
#endif
#define _titan_letgo_rules_included

/** Pure rule: what is left of `now` when it may be at most `most` (-1 in either: no such clip, no limit). */
stock int TitanAmmo_AtMost(int now, int most)
{
	return most >= 0 && now > most ? most : now;
}
