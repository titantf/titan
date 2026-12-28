// Mini hats on a pet or a building (titantf/titan#1998): what the player wears,
// from the loadout titan-api has, and the entities that show it. pets_tf2/hats.sp
// and buildinghats/sets.sp say where, for whom and while how many edicts are free.
//
// Include titan-hud/unusual_data.sp and unusual-pure.sp first: the effect of an
// Unusual copy is read and placed as every other one is (#1449).
#if defined _titan_minihats_worn_included
 #endinput
#endif
#define _titan_minihats_worn_included

#include <titan/api>
#include <titan/common/entity>
#include <titan/common/particle>
#include <titan/effect-end>
#include <titan/minihats>

/** The engine's EF_NODRAW. */
#define MINIHAT_NODRAW 0x20

enum struct MiniHatWorn
{
	int hat;     // its row + 1, 0 = none
	int unusual; // UNUSUAL_*: the kind of its effect
	char system[UNUSUAL_SYSTEM_LEN];
}

/** OnMapStart. */
stock void MiniHat_Precache()
{
	for (int row = 0; row < MiniHat_Count(); row++)
	{
		char model[80];
		MiniHat_Model(row, model, sizeof(model));
		PrecacheModel(model);
	}
}

/** Reads loadout slot "<slot><n>" (n from 1); true when another hat or effect is in it now. */
stock bool MiniHat_Read(int client, const char[] slot, int n, MiniHatWorn worn)
{
	MiniHatWorn now;
	char path[64], text[UNUSUAL_SYSTEM_LEN + 8];
	FormatEx(path, sizeof(path), "loadout.slots.%s%d.function", slot, n);
	if (TitanAPI_GetString(client, path, text, sizeof(text)))
	{
		now.hat = MiniHat_Find(text) + 1;
	}
	FormatEx(path, sizeof(path), "loadout.slots.%s%d.unusual", slot, n);
	if (now.hat != 0 && TitanAPI_GetString(client, path, text, sizeof(text)))
	{
		now.unusual = Unusual_Parse(text, now.system, UNUSUAL_SYSTEM_LEN);
	}
	bool changed = now.hat != worn.hat || now.unusual != worn.unusual || !StrEqual(now.system, worn.system);
	worn.hat = now.hat;
	worn.unusual = now.unusual;
	strcopy(worn.system, UNUSUAL_SYSTEM_LEN, now.system);
	return changed;
}

/** `offset`, turned by `angles`, added to `at`. */
stock void MiniHat_Turn(const float at[3], const float angles[3], const float offset[3], float pos[3])
{
	float ahead[3], right[3], up[3];
	GetAngleVectors(angles, ahead, right, up);
	for (int i = 0; i < 3; i++)
	{
		pos[i] = at[i] + ahead[i] * offset[0] - right[i] * offset[1] + up[i] * offset[2];
	}
}

/** Puts `child` on `parent` or on one of its attachments ("" = none), at a place and angles measured from there. */
stock void MiniHat_Put(int child, int parent, const char[] attachment, const float pos[3], const float angles[3])
{
	SetVariantString("!activator");
	AcceptEntityInput(child, "SetParent", parent, child);
	if (attachment[0] != '\0')
	{
		SetVariantString(attachment);
		AcceptEntityInput(child, "SetParentAttachment", parent, child);
	}
	TeleportEntity(child, pos, angles, NULL_VECTOR); // with a parent these are measured from it
}

/** A hat that stands nowhere yet (MiniHat_Put), or -1. `blue`: in the colours of that team when it has them. */
stock int MiniHat_Make(int row, float scale, bool blue, const char[] name)
{
	int hat = CreateEntityByName("prop_dynamic_override");
	if (hat <= MaxClients) // -1 when no edict is free (#909)
	{
		return -1;
	}
	if (!Titan_EntSlot(hat))
	{
		RemoveEntity(hat);
		return -1;
	}
	char model[80];
	MiniHat_Model(row, model, sizeof(model));
	PrecacheModel(model);
	DispatchKeyValue(hat, "model", model);
	DispatchKeyValue(hat, "targetname", name);
	DispatchKeyValue(hat, "solid", "0"); // nothing hits it: not the sight line of a sentry, not a shot
	DispatchSpawn(hat);
	SetEntPropFloat(hat, Prop_Send, "m_flModelScale", scale);
	SetEntProp(hat, Prop_Send, "m_nSkin", blue ? 1 : 0);
	return hat;
}

/** The effect of an Unusual hat, on the hat, or -1. `floor`: how high its point may be at the lowest, from the hat's origin. */
stock int MiniHat_Shine(int hat, float scale, MiniHatWorn worn, float floor)
{
	if (worn.unusual == UNUSUAL_NONE || Titan_PrecacheParticle(worn.system) == INVALID_STRING_INDEX)
	{
		return -1;
	}
	int effect = CreateEntityByName("info_particle_system");
	if (effect <= MaxClients)
	{
		return -1;
	}
	if (!Titan_EntSlot(effect))
	{
		RemoveEntity(effect);
		return -1;
	}
	DispatchKeyValue(effect, "effect_name", worn.system);
	DispatchSpawn(effect);
	float pos[3], angles[3];
	MiniHat_Middle(worn.hat - 1, scale, pos);
	pos[2] = Unusual_Height(Unusual_Offset(worn.unusual, worn.system), pos[2], 0.0);
	if (pos[2] < floor)
	{
		pos[2] = floor;
	}
	MiniHat_Put(effect, hat, "", pos, angles);
	ActivateEntity(effect);
	AcceptEntityInput(effect, "Start");
	return effect;
}

/** The entity of a reference, or -1; 0 and INVALID_ENT_REFERENCE are none. */
stock int MiniHat_Entity(int ref)
{
	int entity = ref == 0 || ref == INVALID_ENT_REFERENCE ? -1 : EntRefToEntIndex(ref);
	return entity > MaxClients ? entity : -1;
}

stock void MiniHat_Remove(int &ref)
{
	int entity = MiniHat_Entity(ref);
	if (entity != -1)
	{
		RemoveEntity(entity);
	}
	ref = INVALID_ENT_REFERENCE;
}

/** As MiniHat_Remove, for an effect: its sparks go too (#4448). */
stock void MiniHat_Dim(int &ref)
{
	Titan_EndEffect(MiniHat_Entity(ref));
	ref = INVALID_ENT_REFERENCE;
}

/** Draws a hat, or not; then its effect ends, and its plugin makes a new one when the hat is drawn again. */
stock void MiniHat_Show(int hat, int &effect, bool show)
{
	int entity = MiniHat_Entity(hat);
	if (entity != -1)
	{
		int effects = GetEntProp(entity, Prop_Send, "m_fEffects");
		SetEntProp(entity, Prop_Send, "m_fEffects", show ? effects & ~MINIHAT_NODRAW : effects | MINIHAT_NODRAW);
	}
	if (!show)
	{
		MiniHat_Dim(effect);
	}
}
