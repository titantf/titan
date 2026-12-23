// What floats over a player's head, and where (#1445). SHARED: titles
// (titan-hud), emotes and the AFK sprite (titan-effects), legend names
// (titan-legends) and anything new, such as names over robots. Use these
// functions instead of a fixed height, so everything keeps the same gap above
// the head at every player size and nothing overlaps.
//
// From the feet up:
//   head top   the player's hull (82 units, 62 crouched) times the model scale
//   gap        TITAN_OVERHEAD_GAP, the same at every size
//   text       a point_worldtext: its origin is the line the letters stand on,
//              so the letters go up from there
//   gap        TITAN_OVERHEAD_STACK_GAP
//   icon       an env_sprite: its origin is its centre. Without a text it
//              takes the text's place just above the head.
//
// `scale` is always the player's model scale (Titan_OverheadPlayerScale); text
// and icons grow with it between TITAN_OVERHEAD_MIN_FACTOR and _MAX_FACTOR.
// `textBase` and `iconBase` are the size at scale 1.0. Heights are above the
// player's origin: with the entity parented to the player, teleport it to
// { 0, 0, height }. Write only when the scale or the crouch changed.
//
// All functions but the two readers at the end are pure rules, tested by
// tests/test-titan-overhead.sp.
#if defined _titan_overhead_included
 #endinput
#endif
#define _titan_overhead_included

#include <sdktools>

#define TITAN_OVERHEAD_STAND_HULL 82.0 // the game's player hull at scale 1.0
#define TITAN_OVERHEAD_DUCK_HULL 62.0
#define TITAN_OVERHEAD_GAP 8.8         // head top to the letters or the icon
#define TITAN_OVERHEAD_STACK_GAP 2.0   // text to the icon above it
#define TITAN_OVERHEAD_TITLE_SIZE 12.0 // a title's text size at scale 1.0
#define TITAN_OVERHEAD_MIN_FACTOR 0.75 // text and icons stay readable over a tiny player
#define TITAN_OVERHEAD_MAX_FACTOR 2.0  // and do not fill the screen over a boss
#define TITAN_OVERHEAD_MIN_SCALE 0.1   // a player scale outside this is not believed
#define TITAN_OVERHEAD_MAX_SCALE 10.0
#define TITAN_OVERHEAD_TEXT_BELOW 0.1  // TF2 Build letters under their line, per unit of text size
#define TITAN_OVERHEAD_TEXT_ABOVE 0.85 // and above it, accents included

/** A usable player scale: a bad value (0, negative) counts as the normal size. */
stock float Titan_OverheadScale(float scale)
{
	if (!(scale > 0.0)) // NaN too
	{
		return 1.0;
	}
	if (scale < TITAN_OVERHEAD_MIN_SCALE)
	{
		return TITAN_OVERHEAD_MIN_SCALE;
	}
	return scale > TITAN_OVERHEAD_MAX_SCALE ? TITAN_OVERHEAD_MAX_SCALE : scale;
}

/** How much bigger or smaller than normal a text or icon is drawn: the player's scale within the limits. */
stock float Titan_OverheadFactor(float scale)
{
	float factor = Titan_OverheadScale(scale);
	if (factor < TITAN_OVERHEAD_MIN_FACTOR)
	{
		return TITAN_OVERHEAD_MIN_FACTOR;
	}
	return factor > TITAN_OVERHEAD_MAX_FACTOR ? TITAN_OVERHEAD_MAX_FACTOR : factor;
}

/** The top of the player's head above their feet. */
stock float Titan_OverheadHeadTop(float scale, bool ducked)
{
	return (ducked ? TITAN_OVERHEAD_DUCK_HULL : TITAN_OVERHEAD_STAND_HULL) * Titan_OverheadScale(scale);
}

/** The point_worldtext size of a text that is `textBase` over a player of normal size. */
stock float Titan_OverheadTextSize(float scale, float textBase = TITAN_OVERHEAD_TITLE_SIZE)
{
	return textBase * Titan_OverheadFactor(scale);
}

/** Where that text's origin goes: 92 units for a title over a standing player of normal size. */
stock float Titan_OverheadTextHeight(float scale, bool ducked, float textBase = TITAN_OVERHEAD_TITLE_SIZE)
{
	return Titan_OverheadHeadTop(scale, ducked) + TITAN_OVERHEAD_GAP
		+ TITAN_OVERHEAD_TEXT_BELOW * Titan_OverheadTextSize(scale, textBase);
}

/** The top of that text's letters. */
stock float Titan_OverheadTextTop(float scale, bool ducked, float textBase = TITAN_OVERHEAD_TITLE_SIZE)
{
	return Titan_OverheadTextHeight(scale, ducked, textBase)
		+ TITAN_OVERHEAD_TEXT_ABOVE * Titan_OverheadTextSize(scale, textBase);
}

/** The size (units) of an icon that is `iconBase` over a player of normal size. */
stock float Titan_OverheadIconSize(float scale, float iconBase)
{
	return iconBase * Titan_OverheadFactor(scale);
}

/** Where that icon's centre goes: above the text when the player has one (`titled`), else just above the head. */
stock float Titan_OverheadIconHeight(float scale, bool ducked, bool titled, float iconBase,
	float textBase = TITAN_OVERHEAD_TITLE_SIZE)
{
	float bottom = titled
		? Titan_OverheadTextTop(scale, ducked, textBase) + TITAN_OVERHEAD_STACK_GAP
		: Titan_OverheadHeadTop(scale, ducked) + TITAN_OVERHEAD_GAP;
	return bottom + 0.5 * Titan_OverheadIconSize(scale, iconBase);
}

/** The scale `client` (in game) is drawn at now, made usable. */
stock float Titan_OverheadPlayerScale(int client)
{
	return HasEntProp(client, Prop_Send, "m_flModelScale")
		? Titan_OverheadScale(GetEntPropFloat(client, Prop_Send, "m_flModelScale")) : 1.0;
}

/** `client` (in game) is crouched, or on the way down. */
stock bool Titan_OverheadDucked(int client)
{
	return (GetEntityFlags(client) & FL_DUCKING) != 0;
}
