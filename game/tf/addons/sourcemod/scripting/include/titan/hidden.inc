// Is this player hidden (#1446)? The one answer for anything Titan hangs on a
// player: titles (titan-hud), emotes and trails (titan-effects), skins and
// respawn effects (titan-cosmetics), Titan+ trails (titan-plus), chat bubbles
// (titan-chat), glowing dust (titan-consumables), legend names (titan-legends)
// and pets (pets_tf2). A hidden player is cloaked, feigning death with the Dead
// Ringer, invisible from a spell, power or perk, or disguised: any of those
// attachments would give them away. Not for a carried objective (the Hot
// Potato, a briefcase): seeing its holder is the game.
//
// How to use it: take the attachment away in TF2_OnConditionAdded when
// Titan_HidesCondition(condition), give it back in TF2_OnConditionRemoved only
// when Titan_IsHidden(client) is false (two of them can overlap: the Dead
// Ringer cloaks as well), and ask Titan_IsHidden before you create one.
//
// Only conditions are known here. A plugin that only turns a player's render
// alpha down sets none, so it does not count as hidden.
#if defined _titan_hidden_included
 #endinput
#endif
#define _titan_hidden_included

#include <tf2>
#include <tf2_stocks>

/** Pure rule (tests/test-titan-overhead.sp): a player with this condition is hidden. */
stock bool Titan_HidesCondition(TFCond condition)
{
	return condition == TFCond_Cloaked || condition == TFCond_DeadRingered || condition == TFCond_Stealthed
		|| condition == TFCond_StealthedUserBuffFade || condition == TFCond_Disguised;
}

/**
 * `client` (in game) is hidden right now. A cloaked Spy who flickers after a
 * bump still is: the game shows a shimmer then, not who it is.
 */
stock bool Titan_IsHidden(int client)
{
	return TF2_IsPlayerInCondition(client, TFCond_Cloaked)
		|| TF2_IsPlayerInCondition(client, TFCond_DeadRingered)
		|| TF2_IsPlayerInCondition(client, TFCond_Stealthed)
		|| TF2_IsPlayerInCondition(client, TFCond_StealthedUserBuffFade)
		|| TF2_IsPlayerInCondition(client, TFCond_Disguised);
}
