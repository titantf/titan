// Looks of a death ragdoll: the client decides how a body is drawn once, when
// the `tf_ragdoll` first reaches it. A body is styled in place while no client
// has it yet (the same frame it was made), or swapped for a styled copy the
// frame after. Used by the Midas Touch cheat (titan-cheats), the Golden and Ice
// skins and the Death Ragdoll items (titan-cosmetics, #1346, #1487, #1485).
#if defined _titan_common_ragdoll_included
 #endinput
#endif
#define _titan_common_ragdoll_included

#include <sdktools>
#include <tf2_stocks>
#include <titan/common/entity>

/** Copy what the client needs to draw the same ragdoll (position, force, pose flags, scales). */
static stock void Titan_CopyRagdoll(int from, int to)
{
	static const char vectors[][] = { "m_vecRagdollOrigin", "m_vecRagdollVelocity", "m_vecForce" };
	static const char ints[][] = { "m_iPlayerIndex", "m_nForceBone", "m_bBurning", "m_bElectrocuted", "m_bFeignDeath",
		"m_bWasDisguised", "m_bOnGround", "m_bCloaked", "m_iDamageCustom", "m_iTeam", "m_iClass" };
	static const char floats[][] = { "m_flHeadScale", "m_flTorsoScale", "m_flHandScale" };
	float vec[3];
	for (int i = 0; i < sizeof(vectors); i++)
	{
		if (HasEntProp(from, Prop_Send, vectors[i]))
		{
			GetEntPropVector(from, Prop_Send, vectors[i], vec);
			SetEntPropVector(to, Prop_Send, vectors[i], vec);
		}
	}
	for (int i = 0; i < sizeof(ints); i++)
	{
		if (HasEntProp(from, Prop_Send, ints[i]))
		{
			SetEntProp(to, Prop_Send, ints[i], GetEntProp(from, Prop_Send, ints[i]));
		}
	}
	for (int i = 0; i < sizeof(floats); i++)
	{
		if (HasEntProp(from, Prop_Send, floats[i]))
		{
			SetEntPropFloat(to, Prop_Send, floats[i], GetEntPropFloat(from, Prop_Send, floats[i]));
		}
	}
	// The dead player, whose model the client draws: a handle in today's TF2 (m_iPlayerIndex
	// above is the old name and no longer exists, #50).
	if (HasEntProp(from, Prop_Send, "m_hPlayer"))
	{
		SetEntPropEnt(to, Prop_Send, "m_hPlayer", GetEntPropEnt(from, Prop_Send, "m_hPlayer"));
	}
	// A tf_ragdoll sends its place as m_vecRagdollOrigin only: reading "m_vecOrigin" from it
	// throws, which left every statue unmade (#1346).
	if (HasEntProp(from, Prop_Send, "m_vecRagdollOrigin"))
	{
		GetEntPropVector(from, Prop_Send, "m_vecRagdollOrigin", vec);
		TeleportEntity(to, vec, NULL_VECTOR, NULL_VECTOR);
	}
}

/** How a dead body looks. */
enum TitanRagdoll
{
	TitanRagdoll_Gold = 0,     // golden statue
	TitanRagdoll_Ice,          // ice statue
	TitanRagdoll_Burning,      // on fire
	TitanRagdoll_Electrocuted, // sparks
	TitanRagdoll_Ash,          // burns away to ash
	TitanRagdoll_Dissolve,     // the Cow Mangler's dissolve
	TitanRagdoll_Shatter,      // falls apart, then the parts dissolve (the Cow Mangler's charged shot)
	TitanRagdoll_Decapitated,  // the head comes off
	TitanRagdoll_Gibs,         // blown to pieces
	TitanRagdoll_Launch        // thrown high into the air
}

/** Sideways and upward push of a launched body, and its start speed (2048 is the most the game sends). */
#define TITAN_RAGDOLL_LAUNCH_SIDE 180000.0
#define TITAN_RAGDOLL_LAUNCH_UP 800000.0
#define TITAN_RAGDOLL_LAUNCH_SPEED 2000.0

/**
 * Write `style` on a `tf_ragdoll` that no client has seen yet. Looks that would
 * hide or change it go off first; flames and sparks of the kill itself stay.
 */
stock void Titan_StyleRagdoll(int ragdoll, TitanRagdoll style)
{
	SetEntProp(ragdoll, Prop_Send, "m_bGib", style == TitanRagdoll_Gibs ? 1 : 0);
	SetEntProp(ragdoll, Prop_Send, "m_bGoldRagdoll", style == TitanRagdoll_Gold ? 1 : 0);
	SetEntProp(ragdoll, Prop_Send, "m_bIceRagdoll", style == TitanRagdoll_Ice ? 1 : 0);
	SetEntProp(ragdoll, Prop_Send, "m_bBecomeAsh", style == TitanRagdoll_Ash ? 1 : 0);
	SetEntProp(ragdoll, Prop_Send, "m_bCloaked", 0);
	int custom = GetEntProp(ragdoll, Prop_Send, "m_iDamageCustom");
	if (custom == TF_CUSTOM_PLASMA || custom == TF_CUSTOM_PLASMA_CHARGED || custom == TF_CUSTOM_GOLD_WRENCH)
	{
		SetEntProp(ragdoll, Prop_Send, "m_iDamageCustom", 0);
	}
	switch (style)
	{
		case TitanRagdoll_Burning: SetEntProp(ragdoll, Prop_Send, "m_bBurning", 1);
		case TitanRagdoll_Electrocuted: SetEntProp(ragdoll, Prop_Send, "m_bElectrocuted", 1);
		case TitanRagdoll_Dissolve: SetEntProp(ragdoll, Prop_Send, "m_iDamageCustom", TF_CUSTOM_PLASMA);
		case TitanRagdoll_Shatter: SetEntProp(ragdoll, Prop_Send, "m_iDamageCustom", TF_CUSTOM_PLASMA_CHARGED);
		case TitanRagdoll_Decapitated: SetEntProp(ragdoll, Prop_Send, "m_iDamageCustom", TF_CUSTOM_DECAPITATION);
		case TitanRagdoll_Launch: Titan_LaunchRagdoll(ragdoll);
	}
}

/** Up and away, in the direction the kill pushed the body (any direction when it did not). */
static stock void Titan_LaunchRagdoll(int ragdoll)
{
	float push[3];
	GetEntPropVector(ragdoll, Prop_Send, "m_vecForce", push);
	push[2] = 0.0;
	if (NormalizeVector(push, push) < 1.0)
	{
		float angle = GetRandomFloat(0.0, 2.0 * FLOAT_PI);
		push[0] = Cosine(angle);
		push[1] = Sine(angle);
	}
	float force[3], speed[3];
	for (int i = 0; i < 2; i++)
	{
		force[i] = push[i] * TITAN_RAGDOLL_LAUNCH_SIDE;
		speed[i] = push[i] * TITAN_RAGDOLL_LAUNCH_SPEED * 0.25;
	}
	force[2] = TITAN_RAGDOLL_LAUNCH_UP;
	speed[2] = TITAN_RAGDOLL_LAUNCH_SPEED;
	SetEntPropVector(ragdoll, Prop_Send, "m_vecForce", force);
	SetEntPropVector(ragdoll, Prop_Send, "m_vecRagdollVelocity", speed);
	SetEntProp(ragdoll, Prop_Send, "m_nForceBone", 1);
	// A body on the ground can play a death animation, which drops the push.
	SetEntProp(ragdoll, Prop_Send, "m_bOnGround", 0);
}

/** `victim`'s death ragdoll, or -1. */
stock int Titan_RagdollOf(int victim)
{
	int ragdoll = GetEntPropEnt(victim, Prop_Send, "m_hRagdoll");
	if (!Titan_IsValidEnt(ragdoll))
	{
		return -1;
	}
	char classname[32];
	GetEntityClassname(ragdoll, classname, sizeof(classname));
	return StrEqual(classname, "tf_ragdoll") ? ragdoll : -1;
}

/**
 * Swap `victim`'s death ragdoll for a copy that looks like `style`. Call it the
 * frame after player_death: the engine makes the ragdoll after the event. False
 * when there is no body to swap (none, blown to pieces, no edict room).
 */
stock bool Titan_SwapRagdoll(int victim, TitanRagdoll style)
{
	int old = Titan_RagdollOf(victim);
	if (old == -1 || GetEntProp(old, Prop_Send, "m_bGib") != 0 || !Titan_CanSpawnEntity())
	{
		return false;
	}
	int ragdoll = CreateEntityByName("tf_ragdoll");
	if (!Titan_IsValidEnt(ragdoll))
	{
		return false;
	}
	Titan_CopyRagdoll(old, ragdoll);
	Titan_StyleRagdoll(ragdoll, style);
	DispatchSpawn(ragdoll);
	ActivateEntity(ragdoll);
	SetEntPropEnt(victim, Prop_Send, "m_hRagdoll", ragdoll);
	RemoveEntity(old);
	return true;
}

/** The body is a statue of this kind already, or has turned to ash. */
static stock bool Titan_RagdollDone(int victim, const char[] statue)
{
	int ragdoll = Titan_RagdollOf(victim);
	return ragdoll != -1 && (GetEntProp(ragdoll, Prop_Send, "m_bBecomeAsh") != 0 || GetEntProp(ragdoll, Prop_Send, statue) != 0);
}

/**
 * Turn `victim`'s death ragdoll into a gold statue. Call it the frame after
 * player_death. False when there is no ragdoll to turn (gibbed, turned to ash,
 * already gold, no edict room).
 */
stock bool Titan_GoldRagdoll(int victim)
{
	return !Titan_RagdollDone(victim, "m_bGoldRagdoll") && Titan_SwapRagdoll(victim, TitanRagdoll_Gold);
}

/** The same as an ice statue; false when it is ice already, too. */
stock bool Titan_IceRagdoll(int victim)
{
	return !Titan_RagdollDone(victim, "m_bIceRagdoll") && Titan_SwapRagdoll(victim, TitanRagdoll_Ice);
}
