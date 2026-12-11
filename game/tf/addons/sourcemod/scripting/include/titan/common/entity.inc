// Shared entity/player stocks (ported from titan/stock/entity.sp, player.sp).
// FROZEN for domains (docs/game/ARCHITECTURE.md §10.1.1).
#if defined _titan_common_entity_included
 #endinput
#endif
#define _titan_common_entity_included

#include <sdktools>

/**
 * Edicts kept free below GetMaxEntities() for the map and the game: cosmetic
 * spawns stop there (148 free = the old fixed 1900 of 2048). The limit is never
 * hard-coded, so a raise of the engine's edict limit needs no code change.
 */
#define TITAN_ENTITY_RESERVE 148

/**
 * Size of a per-entity array (indexed by entity index). Pawn sizes globals at
 * compile time; Titan_EntitySlotsCheck() logs at map start when the engine
 * allows more edicts than this, and Titan_EntSlot() keeps every index inside.
 */
#define TITAN_ENTITY_SLOTS 2049

stock bool Titan_IsValidClient(int client, bool allowBots = true)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client)
		&& (allowBots || !IsFakeClient(client)) && !IsClientSourceTV(client) && !IsClientReplay(client);
}

stock bool Titan_IsValidEnt(int entity)
{
	return entity > MaxClients && IsValidEntity(entity) && IsValidEdict(entity);
}

stock int Titan_GetEntityCount()
{
	int count = 0;
	int max = GetMaxEntities();
	for (int i = MaxClients + 1; i < max; i++)
	{
		if (IsValidEdict(i))
		{
			count++;
		}
	}
	return count;
}

/** More than `reserve` edicts are still free below the engine's limit. */
stock bool Titan_EntityRoom(int reserve = TITAN_ENTITY_RESERVE)
{
	return GetMaxEntities() - Titan_GetEntityCount() > reserve;
}

stock bool Titan_CanSpawnEntity()
{
	return Titan_EntityRoom(TITAN_ENTITY_RESERVE);
}

/** `entity` is a non-player entity index that fits a TITAN_ENTITY_SLOTS array. */
stock bool Titan_EntSlot(int entity)
{
	return entity > MaxClients && entity < TITAN_ENTITY_SLOTS;
}

/** One past the last entity index that is both an edict and a TITAN_ENTITY_SLOTS slot. */
stock int Titan_EntityEnd()
{
	int max = GetMaxEntities();
	return max < TITAN_ENTITY_SLOTS ? max : TITAN_ENTITY_SLOTS;
}

/** Logs when the engine allows more edicts than TITAN_ENTITY_SLOTS (raise it and rebuild). */
stock void Titan_EntitySlotsCheck()
{
	int max = GetMaxEntities();
	if (max > TITAN_ENTITY_SLOTS)
	{
		LogError("The engine allows %d edicts but per-entity arrays hold %d: raise TITAN_ENTITY_SLOTS and rebuild", max, TITAN_ENTITY_SLOTS);
	}
}

stock bool Titan_VectorsEqual(const float a[3], const float b[3])
{
	return a[0] == b[0] && a[1] == b[1] && a[2] == b[2];
}

/** Parent `child` to `parent`, optionally to an attachment ("head", "flag", "muzzle"…). */
stock void Titan_SetParent(int parent, int child, const char[] attachment = "", const float offset[3] = NULL_VECTOR)
{
	SetVariantString("!activator");
	AcceptEntityInput(child, "SetParent", parent, child);
	if (attachment[0] == '\0')
	{
		return;
	}
	SetVariantString(attachment);
	if (!IsNullVector(offset))
	{
		TeleportEntity(child, offset, NULL_VECTOR, NULL_VECTOR);
		AcceptEntityInput(child, "SetParentAttachmentMaintainOffset", parent, child);
	}
	else
	{
		AcceptEntityInput(child, "SetParentAttachment", parent, child);
	}
}

stock float Titan_GetDistance(int a, int b)
{
	float pa[3], pb[3];
	GetEntPropVector(a, Prop_Send, "m_vecOrigin", pa);
	GetEntPropVector(b, Prop_Send, "m_vecOrigin", pb);
	return GetVectorDistance(pa, pb);
}

stock void Titan_ScreenShake(int client, float intensity = 30.0, float duration = 10.0, float frequency = 3.0)
{
	BfWrite bf = UserMessageToBfWrite(StartMessageOne("Shake", client));
	if (bf == null)
	{
		return;
	}
	bf.WriteByte(0);
	bf.WriteFloat(intensity);
	bf.WriteFloat(duration);
	bf.WriteFloat(frequency);
	EndMessage();
}

/** Human players in game (optionally only on `team`, -1 = any). */
stock int Titan_CountPlayers(int team = -1, bool aliveOnly = false, bool includeBots = false)
{
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Titan_IsValidClient(i, includeBots) && (team == -1 || GetClientTeam(i) == team)
			&& (!aliveOnly || IsPlayerAlive(i)))
		{
			count++;
		}
	}
	return count;
}

/** Random in-game player (0 when none). */
stock int Titan_GetRandomPlayer(int team = -1, bool aliveOnly = false, bool includeBots = false)
{
	int candidates[MAXPLAYERS + 1];
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Titan_IsValidClient(i, includeBots) && (team == -1 || GetClientTeam(i) == team)
			&& (!aliveOnly || IsPlayerAlive(i)))
		{
			candidates[count++] = i;
		}
	}
	return count == 0 ? 0 : candidates[GetRandomInt(0, count - 1)];
}

/** Kill an entity later by reference (safe across index reuse). */
stock void Titan_KillEntityIn(int entity, float seconds)
{
	if (!Titan_IsValidEnt(entity))
	{
		return;
	}
	char output[64];
	Format(output, sizeof(output), "OnUser1 !self:Kill::%.2f:1", seconds);
	SetVariantString(output);
	AcceptEntityInput(entity, "AddOutput");
	AcceptEntityInput(entity, "FireUser1");
}
