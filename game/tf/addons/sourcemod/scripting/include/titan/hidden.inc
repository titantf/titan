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
// A disguised Spy is hidden in the same way, and shows the enemy team the titan
// look of the player they copy instead (#1841): Titan_ShowsDisguise and
// Titan_SeesDisguise below, and include/titan/disguise.inc, which follows it.
//
// A prop in Prop Hunt is hidden for its whole life, without a condition
// (#2594): Titan_IsProp. It gets its look back when it spawns as a hunter.
//
// Nothing else is known here. A plugin that only turns a player's render
// alpha down sets no condition, so it does not count as hidden.
#if defined _titan_hidden_included
 #endinput
#endif
#define _titan_hidden_included

#include <tf2>
#include <tf2_stocks>

/** OBS_MODE_IN_EYE: a spectator in the eyes of the player they watch. */
#define TITAN_OBS_IN_EYE 4

/** Pure rule (tests/test-titan-overhead.sp): a player with this condition is hidden. */
stock bool Titan_HidesCondition(TFCond condition)
{
	return condition == TFCond_Cloaked || condition == TFCond_DeadRingered || condition == TFCond_Stealthed
		|| condition == TFCond_StealthedUserBuffFade || condition == TFCond_Disguised;
}

/** Pure rule (tests/test-titan-overhead.sp): this team hides as props under this `sm_servertype`. */
stock bool Titan_PropsHide(const char[] serverType, int team)
{
	return team == view_as<int>(TFTeam_Red) && StrContains(serverType, "Prop Hunt", false) != -1;
}

/** `client` (in game) is a prop in Prop Hunt. Asked in transmit hooks, so the server type is read once a second. */
stock bool Titan_IsProp(int client)
{
	static ConVar serverType;
	static float next;
	static bool hide;
	float now = GetEngineTime();
	if (now >= next)
	{
		next = now + 1.0;
		if (serverType == null)
		{
			serverType = FindConVar("sm_servertype");
		}
		char type[64];
		if (serverType != null)
		{
			serverType.GetString(type, sizeof(type));
		}
		hide = Titan_PropsHide(type, view_as<int>(TFTeam_Red));
	}
	return hide && GetClientTeam(client) == view_as<int>(TFTeam_Red);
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
		|| TF2_IsPlayerInCondition(client, TFCond_Disguised)
		|| Titan_IsProp(client);
}

/** What a disguise needs now (Titan_DisguiseNext). */
enum TitanDisguiseStep
{
	TitanDisguise_None,     // no disguise, and none was followed
	TitanDisguise_Start,    // a new one: whatever was copied before goes first
	TitanDisguise_Follow,   // the same one: the target may look different now
	TitanDisguise_Keep,     // the target died, left, or there never was one: the last look stays
	TitanDisguise_End,      // over: nothing of it stays
}

/**
 * The enemy team sees the look of the player that `client` (in game) copies
 * right now (#1841): disguised, and hidden in no other way.
 */
stock bool Titan_ShowsDisguise(int client)
{
	return IsPlayerAlive(client) && TF2_IsPlayerInCondition(client, TFCond_Disguised)
		&& !TF2_IsPlayerInCondition(client, TFCond_Cloaked)
		&& !TF2_IsPlayerInCondition(client, TFCond_DeadRingered)
		&& !TF2_IsPlayerInCondition(client, TFCond_Stealthed)
		&& !TF2_IsPlayerInCondition(client, TFCond_StealthedUserBuffFade);
}

/** The player in game that the disguised `client` copies, or 0: nobody of that team to copy, or they left. */
stock int Titan_DisguiseTarget(int client)
{
	int target = GetEntPropEnt(client, Prop_Send, "m_hDisguiseTarget");
	return target > 0 && target <= MaxClients && target != client && IsClientInGame(target) ? target : 0;
}

/**
 * Pure rule: a player of `viewerTeam` sees the copied look on a disguised Spy
 * of `spyTeam`. Only the enemy team does; the Spy, their team and spectators
 * see what they always saw.
 */
stock bool Titan_SeesDisguise(int spyTeam, int viewerTeam)
{
	return spyTeam >= 2 && viewerTeam >= 2 && spyTeam != viewerTeam;
}

/**
 * Pure rule: a disguise as a Spy of the viewer's own team. The game draws that
 * one like a Spy of theirs who is disguised: masked and without hats. Such a
 * Spy shows no title or effect either, so a copied one would give it away.
 */
stock bool Titan_DisguiseMasked(int disguiseClass, int disguiseTeam, int viewerTeam)
{
	return disguiseClass == view_as<int>(TFClass_Spy) && disguiseTeam == viewerTeam;
}

/**
 * Pure rule: the next step for a player whose disguise was followed (`was`) as
 * `wasClass` of `wasTeam`, copying `wasTarget` (a user id, 0 is nobody), and
 * who is disguised now (`now`) as the other three, `alive` when that target
 * is. Another class, team or target is another disguise.
 */
stock TitanDisguiseStep Titan_DisguiseNext(bool was, int wasClass, int wasTeam, int wasTarget,
	bool now, int nowClass, int nowTeam, int nowTarget, bool alive)
{
	if (!now)
	{
		return was ? TitanDisguise_End : TitanDisguise_None;
	}
	if (!was || nowClass != wasClass || nowTeam != wasTeam || (nowTarget != 0 && nowTarget != wasTarget))
	{
		return TitanDisguise_Start;
	}
	return nowTarget != 0 && alive ? TitanDisguise_Follow : TitanDisguise_Keep;
}

/**
 * `viewer` looks at `client` (both in game) from outside, not out of their own
 * eyes: a model on the body would stand in that view. The player does while
 * they taunt or use third person, a spectator unless they spectate in first
 * person. For the SetTransmit hook of such a model.
 */
stock bool Titan_SeesFromOutside(int viewer, int client)
{
	if (viewer == client)
	{
		return TF2_IsPlayerInCondition(client, TFCond_Taunting) || GetEntProp(client, Prop_Send, "m_nForceTauntCam") != 0;
	}
	return IsPlayerAlive(viewer) || GetEntPropEnt(viewer, Prop_Send, "m_hObserverTarget") != client
		|| GetEntProp(viewer, Prop_Send, "m_iObserverMode") != TITAN_OBS_IN_EYE;
}
