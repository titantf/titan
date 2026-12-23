// Taking a weapon found in the fight (titantf/titan#1348): the parts
// titan-robotweapons (pickup.sp) and titan-legends (weapon-pickup.sp) share.
// - The player presses TF2's own pickup key (H by default); walking over a
//   weapon does nothing. That key sends `+use_action_slot_item_server`, which
//   TF2 uses for its own dropped weapons and then for the canteen. It reaches
//   the game as before when none of our weapons is in reach.
// - The weapon takes one slot: what the player had there goes, boots, shields
//   and backpacks with it, and nothing else.
// - Its stats are the ones it had when it dropped, to the number.
// - The player has one found weapon at a time, a robot's or a Legend's.
// - It is saved in the player's Titan inventory once (`items.weapon.keep`).
#if defined _titan_found_weapon_included
 #endinput
#endif
#define _titan_found_weapon_included

#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <titan/api>
#include <titan/common/chat>
#include <titan/events/items>
#include <titan/found-weapon-rules>
#include <tf2attributes>

/**
 * A player has one found weapon at a time, so before one plugin gives them its
 * weapon it asks the other to put down theirs: it lies on the floor under them
 * and they have their own weapon again. True when they hold none of that
 * plugin's (any more), false when there is no entity room: they keep it.
 */
native bool TitanRobotWeapons_DropHeld(int client);
native bool TitanLegends_DropHeld(int client);

// tf_econ_data (vendored; no include in the repo): declared here, optional (TitanFound_MarkOptional).
native bool TF2Econ_GetAttributeDefinitionString(int attrdef, const char[] key, char[] buffer, int maxlen, const char[] defaultValue = "");

/** `keptBy` of a weapon that is never saved: an admin's test copy, a Legend without loot. */
#define TITAN_FOUND_NEVER_KEPT -1

/** What the inventory keeps of a weapon: what it is and its stats, as it dropped. */
enum struct TitanKeptWeapon
{
	int defindex;
	int classType;
	int slot;
	/** "robot", "giant" or "legend". */
	char source[8];
	char entityClass[64];
	char title[96];
	int attrCount;
	int attrs[TITAN_FOUND_ATTRS_MAX];
	float values[TITAN_FOUND_ATTRS_MAX];
	/** Size it is drawn at (a giant's, #1422); 1.0 or less = normal. */
	float scale;
	/** Durability it has left and had when new (#1599); max 0 = it never wears. */
	int durability;
	int maxDurability;
}

/** The inventory accepts sizes up to this. */
#define TITAN_FOUND_SCALE_MAX 3.0

/** The site answered TitanFound_Keep: `inventoryId` of the new copy, "" when it was not saved. The player may be gone. */
typedef TitanKeptCallback = function void (int tag, const char[] inventoryId);

stock void TitanFound_MarkOptional()
{
	MarkNativeAsOptional("TF2Econ_GetAttributeDefinitionString");
}

/**
 * The stats set on a weapon entity, each with its exact value, without its
 * killstreak look (what its item number brings along is not among them). Returns
 * how many, -1 when they can not be read (tf_econ_data is missing).
 */
stock int TitanFound_ReadStats(int weapon, int[] attrs, float[] values, int maxlen)
{
	if (GetFeatureStatus(FeatureType_Native, "TF2Econ_GetAttributeDefinitionString") != FeatureStatus_Available)
	{
		return -1;
	}
	int ids[TITAN_FOUND_LISTED];
	int listed = TF2Attrib_ListDefIndices(weapon, ids);
	int count = 0;
	for (int i = 0; i < listed && i < sizeof(ids) && count < maxlen; i++)
	{
		Address attr = ids[i] <= 0 || TitanFound_IsLook(ids[i]) ? Address_Null : TF2Attrib_GetByDefIndex(weapon, ids[i]);
		if (attr == Address_Null)
		{
			continue;
		}
		char type[64];
		TF2Econ_GetAttributeDefinitionString(ids[i], "attribute_type", type, sizeof(type));
		float value = TF2Attrib_GetValue(attr);
		if (TitanFound_IsStat(ids[i], type, TF2Attrib_IsIntegerValue(ids[i]), value))
		{
			attrs[count] = ids[i];
			values[count++] = value;
		}
	}
	return count;
}

/** The client command is TF2's pickup key going down. */
stock bool TitanFound_IsPickupKey(KeyValues command)
{
	char name[64];
	return command.GetSectionName(name, sizeof(name)) && StrEqual(name, "+use_action_slot_item_server", false);
}

/** The player can use the pickup key on a weapon now. */
stock bool TitanFound_CanPress(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client) && IsPlayerAlive(client)
		&& !TF2_IsPlayerInCondition(client, TFCond_Taunting);
}

/**
 * How well the weapon on the ground (`prop`, floating `lift` higher than a normal
 * one) is in the player's reach, -1.0 for not at all or behind a wall
 * (TitanFound_Score).
 */
stock float TitanFound_ScoreOf(int client, int prop, float lift)
{
	float eyes[3], angles[3], ahead[3], at[3], to[3], body[3];
	GetClientEyePosition(client, eyes);
	GetClientEyeAngles(client, angles);
	GetAngleVectors(angles, ahead, NULL_VECTOR, NULL_VECTOR);
	GetEntPropVector(prop, Prop_Send, "m_vecOrigin", at);
	MakeVectorFromPoints(eyes, at, to);
	float distance = GetVectorLength(to);
	float dot = distance > 0.0 ? GetVectorDotProduct(to, ahead) / distance : 1.0;
	GetClientAbsOrigin(client, body);
	body[2] += 36.0 + lift; // a bigger weapon is in reach from no further away
	float score = TitanFound_Score(distance, dot, GetVectorDistance(at, body));
	if (score < 0.0)
	{
		return score;
	}
	Handle trace = TR_TraceRayFilterEx(eyes, at, MASK_PLAYERSOLID_BRUSHONLY, RayType_EndPoint, TitanFound_OnWallTrace);
	bool blocked = TR_DidHit(trace);
	delete trace;
	return blocked ? -1.0 : score;
}

public bool TitanFound_OnWallTrace(int entity, int mask)
{
	return entity == 0;
}

/** The player's own weapon of `slot` goes, and the boots, shield or backpack worn in it. */
stock void TitanFound_ClearSlot(int client, int slot)
{
	int active = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon");
	if (active > MaxClients && GetPlayerWeaponSlot(client, slot) == active)
	{
		// A spinning minigun and a sniper's zoom slow the player down.
		TF2_RemoveCondition(client, TFCond_Slowed);
		TF2_RemoveCondition(client, TFCond_Zoomed);
	}
	TF2_RemoveWeaponSlot(client, slot);
	int worn[8];
	int count = 0;
	int entity = -1;
	while (count < sizeof(worn) && (entity = FindEntityByClassname(entity, "tf_wearable*")) != -1)
	{
		if (HasEntProp(entity, Prop_Send, "m_iItemDefinitionIndex") && GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") == client
			&& TitanFound_WornSlot(GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex")) == slot)
		{
			worn[count++] = entity;
		}
	}
	for (int i = 0; i < count; i++)
	{
		TF2_RemoveCondition(client, TFCond_Charging);
		TF2_RemoveWearable(client, worn[i]);
	}
}

/**
 * Save the weapon in the player's Titan inventory. Every call makes a new copy
 * there: ask once per weapon. False when titan-api did not take it (ask again
 * later); the answer comes in TitanFound_OnKept, and then in `callback` with `tag`.
 */
stock bool TitanFound_Keep(int client, const TitanKeptWeapon weapon, TitanKeptCallback callback = INVALID_FUNCTION, int tag = 0)
{
	JSONArray attrs = new JSONArray();
	for (int i = 0; i < weapon.attrCount; i++)
	{
		JSONObject attr = new JSONObject();
		attr.SetInt("id", weapon.attrs[i]);
		attr.SetFloat("value", weapon.values[i]);
		attrs.Push(attr);
		delete attr;
	}
	JSONObject payload = new JSONObject();
	payload.Set("attrs", attrs);
	delete attrs;
	payload.SetInt("classType", weapon.classType);
	payload.SetInt("defindex", TitanFound_KeptDefindex(weapon.defindex));
	payload.SetString("entityClass", weapon.entityClass);
	payload.SetInt("slot", weapon.slot);
	payload.SetString("source", weapon.source);
	payload.SetString("title", weapon.title);
	if (weapon.scale > 1.0)
	{
		payload.SetFloat("scale", weapon.scale > TITAN_FOUND_SCALE_MAX ? TITAN_FOUND_SCALE_MAX : weapon.scale);
	}
	if (weapon.maxDurability > 0)
	{
		payload.SetInt("durability", weapon.durability);
		payload.SetInt("maxDurability", weapon.maxDurability);
	}
	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(client));
	pack.WriteCell(GetSteamAccountID(client));
	pack.WriteString(weapon.title);
	pack.WriteCell(tag);
	pack.WriteCell(callback != INVALID_FUNCTION);
	if (callback != INVALID_FUNCTION)
	{
		pack.WriteFunction(callback);
	}
	bool sent = TitanAPI_EmitWithCallback(client, TITAN_EV_ITEMS_WEAPON_KEEP, payload, TITAN_EV_ITEMS_WEAPON_KEEP_FLAGS, TitanFound_OnKept, pack);
	delete payload;
	if (!sent)
	{
		delete pack;
	}
	return sent;
}

/** The site's answer: the weapon is in the player's inventory, or not and why. */
public void TitanFound_OnKept(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data)
{
	DataPack pack = view_as<DataPack>(data);
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	int account = pack.ReadCell();
	char title[96];
	pack.ReadString(title, sizeof(title));
	int tag = pack.ReadCell();
	Function callback = pack.ReadCell() ? pack.ReadFunction() : INVALID_FUNCTION;
	delete pack;
	bool kept = status == TitanEvent_Applied || status == TitanEvent_Duplicate;
	char copy[32];
	if (kept)
	{
		if (result != null && result.HasKey("inventoryId") && !result.IsNull("inventoryId"))
		{
			result.GetString("inventoryId", copy, sizeof(copy));
		}
		LogMessage("kept weapon of [U:1:%d]: \"%s\" is in the Titan inventory (copy %s)", account, title, copy);
	}
	else
	{
		LogMessage("kept weapon of [U:1:%d]: \"%s\" was not saved, status %d code %s", account, title, status, code[0] != '\0' ? code : "-");
	}
	if (client != 0 && IsClientInGame(client))
	{
		if (kept)
		{
			Titan_PrintPlain(client, "\x05%s\x01 is in your Titan inventory now. Dropping it here does not take it away.", title);
		}
		else
		{
			Titan_PrintPlain(client, "\x05%s\x01 could not be saved in your Titan inventory. You can still fight with it here.", title);
		}
	}
	if (callback != INVALID_FUNCTION)
	{
		Call_StartFunction(null, callback);
		Call_PushCell(tag);
		Call_PushString(copy);
		Call_Finish();
	}
}
