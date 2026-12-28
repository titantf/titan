// titan-mvm: the fire rate, move speed and size of a charged robot (#883, charge.sp). Fire rate and
// speed need tf2attributes (optional): without it Charge_Boost and Charge_Unboost do nothing.
// A mission can change a living robot (EventChangeAttributes, such as a fallen gate): TF2 then drops
// its attributes and gives a giant the mission's size again, so Timer_ChargeTick puts both back
// (#3373). Only a value that is still the charge's own is ever taken off: a legend sets its own (#3374).

#undef REQUIRE_PLUGIN
#include <tf2attributes>
#define REQUIRE_PLUGIN

#define CHARGE_ATTR_FIRE_RATE 6     // "fire rate bonus" (lower fires faster)
#define CHARGE_ATTR_MOVE_SPEED 107  // "move speed bonus"
#define CHARGE_WEAPON_SLOTS 3

// What the charge set and what was there before; a set value of 0.0 is none.
static float g_fChargeSpeedSet[MAXPLAYERS + 1];
static float g_fChargeSpeedOwn[MAXPLAYERS + 1];
static int g_iChargeWeapon[MAXPLAYERS + 1][CHARGE_WEAPON_SLOTS];
static float g_fChargeFireSet[MAXPLAYERS + 1][CHARGE_WEAPON_SLOTS];
static float g_fChargeFireOwn[MAXPLAYERS + 1][CHARGE_WEAPON_SLOTS];
static float g_fChargeScaleSet[MAXPLAYERS + 1];

/** Only the state: on a map change the entities are gone already. */
void Charge_ForgetBoost(int client)
{
	g_fChargeSpeedSet[client] = 0.0;
	g_fChargeScaleSet[client] = 0.0;
	for (int slot = 0; slot < CHARGE_WEAPON_SLOTS; slot++)
	{
		g_iChargeWeapon[client][slot] = INVALID_ENT_REFERENCE;
	}
}

static bool Charge_HasAttributes()
{
	return GetFeatureStatus(FeatureType_Native, "TF2Attrib_SetByDefIndex") == FeatureStatus_Available;
}

/** A runtime attribute's value (what the popfile set), 1.0 when it has none. */
static float Charge_AttributeValue(int entity, int index)
{
	Address attribute = TF2Attrib_GetByDefIndex(entity, index);
	return attribute == Address_Null ? 1.0 : TF2Attrib_GetValue(attribute);
}

/**
 * Fires faster and (Australium, Cursed) moves faster, on top of the popfile's own attributes. Every
 * second again: what the robot still has stays as it is, what the game took comes back.
 */
void Charge_Boost(int client, int tier)
{
	if (!Charge_HasAttributes())
	{
		return;
	}
	for (int slot = 0; slot < CHARGE_WEAPON_SLOTS; slot++)
	{
		int weapon = GetPlayerWeaponSlot(client, slot);
		if (weapon <= MaxClients || !IsValidEntity(weapon))
		{
			continue;
		}
		float rate = Charge_AttributeValue(weapon, CHARGE_ATTR_FIRE_RATE);
		if (EntRefToEntIndex(g_iChargeWeapon[client][slot]) == weapon && Charge_IsStill(rate, g_fChargeFireSet[client][slot]))
		{
			continue;
		}
		g_fChargeFireOwn[client][slot] = rate;
		g_fChargeFireSet[client][slot] = Charge_FireRateValue(rate, tier);
		g_iChargeWeapon[client][slot] = EntIndexToEntRef(weapon);
		TF2Attrib_SetByDefIndex(weapon, CHARGE_ATTR_FIRE_RATE, g_fChargeFireSet[client][slot]);
	}
	if (g_fChargeMoveSpeed[tier] == 1.0)
	{
		return;
	}
	float speed = Charge_AttributeValue(client, CHARGE_ATTR_MOVE_SPEED);
	if (!Charge_IsStill(speed, g_fChargeSpeedSet[client]))
	{
		g_fChargeSpeedOwn[client] = speed;
		g_fChargeSpeedSet[client] = speed * g_fChargeMoveSpeed[tier];
		TF2Attrib_SetByDefIndex(client, CHARGE_ATTR_MOVE_SPEED, g_fChargeSpeedSet[client]);
		// A condition change makes TF2 read the new speed now.
		TF2_AddCondition(client, TFCond_SpeedBuffAlly, 0.01);
	}
}

/** Puts the robot's own values back where the boost still is, so the bot's next robot starts from its own. */
void Charge_Unboost(int client)
{
	if (!Charge_HasAttributes())
	{
		return;
	}
	if (Charge_IsStill(Charge_AttributeValue(client, CHARGE_ATTR_MOVE_SPEED), g_fChargeSpeedSet[client]))
	{
		TF2Attrib_SetByDefIndex(client, CHARGE_ATTR_MOVE_SPEED, g_fChargeSpeedOwn[client]);
	}
	g_fChargeSpeedSet[client] = 0.0;
	for (int slot = 0; slot < CHARGE_WEAPON_SLOTS; slot++)
	{
		int weapon = EntRefToEntIndex(g_iChargeWeapon[client][slot]);
		if (weapon > MaxClients && IsValidEntity(weapon)
			&& Charge_IsStill(Charge_AttributeValue(weapon, CHARGE_ATTR_FIRE_RATE), g_fChargeFireSet[client][slot]))
		{
			TF2Attrib_SetByDefIndex(weapon, CHARGE_ATTR_FIRE_RATE, g_fChargeFireOwn[client][slot]);
		}
		g_iChargeWeapon[client][slot] = INVALID_ENT_REFERENCE;
	}
}

// ---- size ----

/**
 * The bigger robot fits where it stands. Next to a wall, a prop or the teleporter it spawned on it
 * would grow into it and never walk again (#1543); it keeps its size there.
 */
bool Charge_HasRoom(int client, float scale)
{
	float at[3], mins[3], maxs[3];
	GetClientAbsOrigin(client, at);
	Walls_Hull(client, mins, maxs);
	float now = GetEntPropFloat(client, Prop_Send, "m_flModelScale");
	if (now > 0.0)
	{
		ScaleVector(mins, scale / now);
		ScaleVector(maxs, scale / now);
	}
	return Stuck_HullClear(at, mins, maxs);
}

void Charge_Grow(int client, float scale)
{
	Charge_SetScale(client, scale);
	g_fChargeScaleSet[client] = scale;
}

/** The game gave a grown giant the mission's size again (#3373): it grows back once it has room. */
void Charge_KeepSize(int client)
{
	float grown = g_fChargeScaleSet[client];
	float now = GetEntPropFloat(client, Prop_Send, "m_flModelScale");
	if (g_bChargeGiant[client] && !Charge_IsStill(now, grown) && Charge_IsStill(now, g_fChargeBaseScale[client])
		&& grown > now && Charge_HasRoom(client, grown))
	{
		Charge_SetScale(client, grown);
	}
}

/** The charge goes from a living robot. A legend has its own size, which can be the same number (#3374). */
void Charge_Ungrow(int client)
{
	char title[MAX_NAME_LENGTH];
	GetClientName(client, title, sizeof(title));
	if (!Charge_IsLegendName(title) && Charge_IsStill(GetEntPropFloat(client, Prop_Send, "m_flModelScale"), g_fChargeScaleSet[client]))
	{
		Charge_SetScale(client, g_fChargeBaseScale[client]);
	}
}

/** A stuck robot (stuck.sp, #1543) goes back to the size its mission gave it for good; the charge stays. */
void Charge_Shrink(int client)
{
	if (g_iChargeTier[client] != CHARGE_NONE)
	{
		Charge_SetScale(client, g_fChargeBaseScale[client]);
		g_fChargeScaleSet[client] = 0.0;
	}
}

static void Charge_SetScale(int client, float scale)
{
	char value[24];
	FormatEx(value, sizeof(value), "%.3f 0", scale > 0.0 ? scale : 1.0);
	SetVariantString(value);
	AcceptEntityInput(client, "SetModelScale");
}
