// Shared particle stocks (ported from titan/stock/particle.sp). FROZEN for domains (§10.1.1).
#if defined _titan_common_particle_included
 #endinput
#endif
#define _titan_common_particle_included

#include <sdktools>
#include <titan/common/entity>

/** Precache a particle system in the ParticleEffectNames table; its index or INVALID_STRING_INDEX. */
stock int Titan_PrecacheParticle(const char[] name)
{
	static int table = INVALID_STRING_TABLE;
	if (table == INVALID_STRING_TABLE)
	{
		table = FindStringTable("ParticleEffectNames");
		if (table == INVALID_STRING_TABLE)
		{
			return INVALID_STRING_INDEX;
		}
	}
	int index = FindStringIndex(table, name);
	if (index == INVALID_STRING_INDEX)
	{
		int count = GetStringTableNumStrings(table);
		if (count >= GetStringTableMaxStrings(table))
		{
			return INVALID_STRING_INDEX;
		}
		bool locked = LockStringTables(false);
		AddToStringTable(table, name);
		LockStringTables(locked);
		index = count;
	}
	return index;
}

/** Spawn an info_particle_system at `pos`; killed after `lifetime` seconds when > 0. Returns the entity or -1. */
stock int Titan_CreateParticleAt(const char[] effect, const float pos[3], float lifetime = 0.0)
{
	if (effect[0] == '\0' || !Titan_CanSpawnEntity())
	{
		return -1;
	}
	int particle = CreateEntityByName("info_particle_system");
	if (!Titan_IsValidEnt(particle))
	{
		return -1;
	}
	TeleportEntity(particle, pos, NULL_VECTOR, NULL_VECTOR);
	DispatchKeyValue(particle, "effect_name", effect);
	DispatchSpawn(particle);
	ActivateEntity(particle);
	AcceptEntityInput(particle, "Start");
	if (lifetime > 0.0)
	{
		Titan_KillEntityIn(particle, lifetime);
	}
	return particle;
}

/** Particle following `entity` (optionally at an attachment). */
stock int Titan_AttachParticle(int entity, const char[] effect, float lifetime = 0.0, const char[] attachment = "")
{
	float pos[3];
	GetEntPropVector(entity, Prop_Send, "m_vecOrigin", pos);
	int particle = Titan_CreateParticleAt(effect, pos, lifetime);
	if (particle != -1)
	{
		Titan_SetParent(entity, particle, attachment);
	}
	return particle;
}
