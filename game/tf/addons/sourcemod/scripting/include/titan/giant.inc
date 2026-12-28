// Giant robots (MvM, Attack on Teufort, Legends): told apart by what the game
// knows, never by name. TF2 marks a popfile's giants with m_bIsMiniBoss and
// draws them bigger (1.75 by default); custom popfiles name their giants
// anything, so "Giant"/"Super"/"Major" in the name missed them
// (titantf/titan#812). A Sentry Buster is a miniboss too but no giant.
#if defined _titan_giant_included
 #endinput
#endif
#define _titan_giant_included

#include <sdktools>

/** A robot drawn at least this big is a giant even without the miniboss flag. */
#define TITAN_GIANT_MIN_SCALE 1.5
/** Part of the Sentry Buster's stock model path. */
#define TITAN_BUSTER_MODEL "bot_sentry_buster"
/** The start of a Sentry Buster's class icon; missions add their own ending. */
#define TITAN_BUSTER_ICON "sentry_buster"
/** The size TF2 draws a giant at by default. */
#define TITAN_GIANT_DEFAULT_SCALE 1.75
/** The biggest size a giant's weapon keeps once dropped (#1422). */
#define TITAN_GIANT_WEAPON_MAX 3.0
/** A dropped weapon floats this far (units) above the floor, a big one higher. */
#define TITAN_WEAPON_DROP_HEIGHT 36.0
/** Room (units) left between the floor and the lowest part of a big one. */
#define TITAN_WEAPON_FLOOR_GAP 4.0

/** Pure rule (tests/test-titan-giant.sp): miniboss flag or giant size, and no Sentry Buster. */
stock bool Titan_IsGiantBy(bool miniBoss, float scale, bool buster)
{
	return !buster && (miniBoss || scale >= TITAN_GIANT_MIN_SCALE);
}

/** Pure rule: the class icon of a Sentry Buster, also a mission's own one (sentry_buster_peppered, #3267). */
stock bool Titan_IsBusterIcon(const char[] icon)
{
	return strncmp(icon, TITAN_BUSTER_ICON, strlen(TITAN_BUSTER_ICON), false) == 0;
}

/** A Sentry Buster: robots wear its stock model (as custom model or as their own). */
stock bool Titan_IsBusterModel(int client)
{
	char model[PLATFORM_MAX_PATH];
	if (HasEntProp(client, Prop_Send, "m_iszCustomModel"))
	{
		GetEntPropString(client, Prop_Send, "m_iszCustomModel", model, sizeof(model));
		if (StrContains(model, TITAN_BUSTER_MODEL, false) != -1)
		{
			return true;
		}
	}
	GetClientModel(client, model, sizeof(model));
	return StrContains(model, TITAN_BUSTER_MODEL, false) != -1;
}

/** Health of TF2's own giant robot of TFClassType `cls`; 0 for a class without a giant model. */
stock int Titan_GiantHealth(int cls)
{
	switch (cls)
	{
		case 1:
		{
			return 1600; // Giant Scout
		}
		case 3:
		{
			return 3800; // Giant Soldier
		}
		case 4:
		{
			return 3300; // Giant Demoman
		}
		case 6:
		{
			return 5000; // Giant Heavy
		}
		case 7:
		{
			return 3000; // Giant Pyro
		}
	}
	return 0;
}

/** `client` is a giant right now (still true in its player_death / player_hurt). */
stock bool Titan_IsGiant(int client)
{
	if (client < 1 || client > MaxClients || !IsClientInGame(client))
	{
		return false;
	}
	bool miniBoss = HasEntProp(client, Prop_Send, "m_bIsMiniBoss") && GetEntProp(client, Prop_Send, "m_bIsMiniBoss") != 0;
	float scale = HasEntProp(client, Prop_Send, "m_flModelScale") ? GetEntPropFloat(client, Prop_Send, "m_flModelScale") : 1.0;
	if (!miniBoss && scale < TITAN_GIANT_MIN_SCALE)
	{
		return false;
	}
	return Titan_IsGiantBy(miniBoss, scale, Titan_IsBusterModel(client));
}

/* ------------------------ a giant's weapon (#1422) ------------------------ */

/** Pure rule: the size a weapon keeps from a giant drawn at `scale`: never below normal, at most TITAN_GIANT_WEAPON_MAX. */
stock float Titan_GiantWeaponScale(float scale)
{
	if (scale <= 1.0)
	{
		return 1.0;
	}
	return scale > TITAN_GIANT_WEAPON_MAX ? TITAN_GIANT_WEAPON_MAX : scale;
}

/**
 * Pure rule: the hand scale at which a held weapon has the size `weapon`. The
 * player's `body` scale already grows it, and hands that are bigger anyway
 * (`own`) stay as they are.
 */
stock float Titan_GiantHandScale(float weapon, float body, float own)
{
	float hands = body > 0.0 ? weapon / body : weapon;
	return hands > own ? hands : own;
}

/** Pure rule: the height above the floor of a weapon at `scale` whose lowest point at normal size is `lowest` (below its origin: negative). */
stock float Titan_WeaponDropHeight(float scale, float lowest)
{
	float height = TITAN_WEAPON_FLOOR_GAP - lowest * scale;
	return scale > 1.0 && height > TITAN_WEAPON_DROP_HEIGHT ? height : TITAN_WEAPON_DROP_HEIGHT;
}

/**
 * Draw a dropped weapon (any animating entity, after its spawn) at `scale`.
 * Returns the height above the floor that keeps it out of the ground.
 */
stock float Titan_SetWeaponSize(int entity, float scale)
{
	if (scale <= 1.0)
	{
		return TITAN_WEAPON_DROP_HEIGHT;
	}
	float mins[3];
	GetEntPropVector(entity, Prop_Send, "m_vecMins", mins); // before the input: it scales the bounds too
	char value[16];
	FormatEx(value, sizeof(value), "%.2f 0", scale);
	SetVariantString(value);
	AcceptEntityInput(entity, "SetModelScale");
	SetEntPropFloat(entity, Prop_Send, "m_flModelScale", scale);
	return Titan_WeaponDropHeight(scale, mins[2]);
}
