// Taking a weapon found in the fight (titantf/titan#1348): the parts
// titan-robotweapons (pickup.sp) and titan-legends (weapon-pickup.sp) share.
// - The player presses TF2's own pickup key (H by default); walking over a
//   weapon does nothing. That key sends `+use_action_slot_item_server`, which
//   TF2 uses for its own dropped weapons and then for the canteen. It reaches
//   the game as before when none of our weapons is in reach.
// - The weapon takes one slot: what the player had there goes, boots, shields
//   and backpacks with it, and nothing else.
// - Its stats are the ones it had when it dropped, to the number.
// - The player has one found weapon per slot, a robot's or a Legend's (#1682).
//   Taking another for that slot puts the one they had on the ground; the other
//   slots stay as they are.
// - It is saved in the player's Titan inventory once (`items.weapon.keep`), with
//   its tier, the robot that dropped it (#1656) and the map, mission and wave
//   (#1652), which only the drop knows.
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
#include <titan/gold-robot>
#include <titan/weapon-rarity>
#include <tf2attributes>

/**
 * A player has one found weapon per slot, so before one plugin gives them its
 * weapon it asks the other to put down theirs of that slot: it lies on the floor
 * under them and the slot is empty. True when they hold none of that plugin's
 * there (any more), false when there is no entity room: they keep it.
 */
native bool TitanRobotWeapons_PutDown(int client, int slot);
native bool TitanLegends_PutDown(int client, int slot);

/** The slots (TitanFound_SlotBit) in which the player has one of that plugin's found weapons now. */
native int TitanRobotWeapons_HeldSlots(int client);
native int TitanLegends_HeldSlots(int client);

/**
 * The slots (TitanFound_SlotBit) that plugin fills when TF2 hands the player a kit
 * (titan/keep-weapon, #7007), with a weapon that stands there or one it gives then.
 * So who gets a slot does not depend on which plugin is asked first: a weapon of
 * a Legend, then a robot weapon they took, then their Titan loadout, then their
 * TF2 loadout on titan.tf.
 */
native int TitanRobotWeapons_KitSlots(int client);
native int TitanLegends_KitSlots(int client);

/**
 * The player lets go of a Legend's weapon that is in their Titan inventory as
 * `inventoryId`: titan-robotweapons lays it down at `origin`, with the model it has
 * on the ground and the rounds left in its clip (-1 = no clip). From then on it is a
 * loadout weapon that is out: who takes it only borrows it (#7016). `weapon` is a
 * TitanKeptWeapon. 1 = it lies there, 0 = no entity room, -1 = robot weapons are off here.
 */
native int TitanRobotWeapons_LayDown(int client, const any[] weapon, int size, const char[] inventoryId, const char[] model,
	const float origin[3], int clip);

// tf_econ_data (vendored; no include in the repo): declared here, optional (TitanFound_MarkOptional).
native bool TF2Econ_GetAttributeDefinitionString(int attrdef, const char[] key, char[] buffer, int maxlen, const char[] defaultValue = "");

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
	TitanWeaponTier tier;
	TitanWeaponRarity rarity;
	/** Who dropped it; health 0 = not known. */
	TitanWeaponRobot robot;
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

/** Roll the tier of a weapon that drops now, by the shares titan-robotweapons has as convars. */
stock TitanWeaponTier TitanFound_RollTier()
{
	return TitanFound_TierOf(GetURandomFloat(),
		TitanFound_TierShare("titan_robotweapons_tier_base", TITAN_TIER_SHARE_BASE),
		TitanFound_TierShare("titan_robotweapons_tier_mythic", TITAN_TIER_SHARE_MYTHIC),
		TitanFound_TierShare("titan_robotweapons_tier_exotic", TITAN_TIER_SHARE_EXOTIC));
}

static stock float TitanFound_TierShare(const char[] name, float share)
{
	ConVar convar = FindConVar(name);
	return convar == null ? share : convar.FloatValue;
}

/**
 * The robot that dies now, as it was: its own attributes (the mission's and its
 * template's, all of them: what a holder never gets is left out when the weapon
 * is used), full health, size and model, its name, and the mission and wave it
 * dies in (#1652).
 */
stock void TitanFound_ReadRobot(int client, TitanWeaponRobot robot)
{
	int count = TitanFound_ReadStats(client, robot.attrs, robot.values, TITAN_FOUND_LISTED);
	robot.attrCount = count > 0 ? count : 0;
	int resource = GetPlayerResourceEntity();
	if (resource > MaxClients && HasEntProp(resource, Prop_Send, "m_iMaxHealth"))
	{
		// With its attributes; the player's own number is the class's.
		robot.health = GetEntProp(resource, Prop_Send, "m_iMaxHealth", _, client);
	}
	if (robot.health <= 0)
	{
		robot.health = GetEntProp(client, Prop_Data, "m_iMaxHealth");
	}
	robot.scale = GetEntPropFloat(client, Prop_Send, "m_flModelScale");
	if (HasEntProp(client, Prop_Send, "m_iszCustomModel"))
	{
		GetEntPropString(client, Prop_Send, "m_iszCustomModel", robot.model, sizeof(TitanWeaponRobot::model));
	}
	if (StrContains(robot.model, ".mdl", false) == -1)
	{
		GetClientModel(client, robot.model, sizeof(TitanWeaponRobot::model));
	}
	// An Australium robot dies in its gold body (#1711): the weapon keeps the robot it was.
	Titan_StockRobotOf(robot.model, sizeof(TitanWeaponRobot::model), GetEntProp(client, Prop_Send, "m_bIsMiniBoss") != 0);
	Titan_StockZombieOf(robot.model, sizeof(TitanWeaponRobot::model));
	TitanFound_LimitRobot(robot);
	GetClientName(client, robot.name, sizeof(TitanWeaponRobot::name));
	TitanFound_CleanName(robot.name);
	int objective = FindEntityByClassname(-1, "tf_objective_resource");
	if (objective == -1 || !HasEntProp(objective, Prop_Send, "m_iszMvMPopfileName"))
	{
		return;
	}
	char path[PLATFORM_MAX_PATH];
	GetEntPropString(objective, Prop_Send, "m_iszMvMPopfileName", path, sizeof(path));
	TitanFound_MissionOf(path, robot.mission, sizeof(TitanWeaponRobot::mission));
	robot.wave = GetEntProp(objective, Prop_Send, "m_nMannVsMachineWaveCount");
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

/** The other plugin is here and has this native. */
stock bool TitanFound_HasNative(const char[] name)
{
	return GetFeatureStatus(FeatureType_Native, name) == FeatureStatus_Available;
}

/** The player just took a weapon for slot `taken`: one log line when it makes a found primary and melee together. */
stock void TitanFound_LogPair(int slots, int taken)
{
	if (TitanFound_IsPair(slots, taken))
	{
		LogMessage("weapon pickups: a player holds a picked-up primary and a picked-up melee together");
	}
}

/** The player's weapon of `slot` goes, and the boots, shield or backpack worn in it. */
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
	JSONArray attrs = TitanFound_AttrList(weapon.attrs, weapon.values, weapon.attrCount);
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
	char word[16];
	TitanFound_TierName(weapon.tier, word, sizeof(word));
	payload.SetString("tier", word);
	TitanRarity_Name(weapon.rarity, word, sizeof(word));
	payload.SetString("rarity", word);
	if (weapon.robot.health > 0)
	{
		JSONObject robot = new JSONObject();
		JSONArray own = TitanFound_AttrList(weapon.robot.attrs, weapon.robot.values, weapon.robot.attrCount);
		robot.Set("attrs", own);
		delete own;
		robot.SetInt("health", weapon.robot.health);
		robot.SetString("model", weapon.robot.model);
		robot.SetFloat("scale", weapon.robot.scale);
		payload.Set("robot", robot);
		delete robot;
	}
	JSONObject from = TitanFound_From(weapon);
	if (from != null)
	{
		payload.Set("from", from);
		delete from;
	}
	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(client));
	pack.WriteCell(GetSteamAccountID(client));
	pack.WriteString(weapon.title);
	pack.WriteCell(weapon.rarity);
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

/**
 * Where the weapon dropped as the event takes it (#1652), null when not known.
 * The site refuses the whole weapon for an empty name or a wave 0, so those are
 * left out. A robot can have no name at all (a mission that writes it in an old
 * encoding): the place is still known. A weapon stays on the map it dropped on,
 * so the map is this one.
 */
static stock JSONObject TitanFound_From(const TitanKeptWeapon weapon)
{
	char path[PLATFORM_MAX_PATH], map[128];
	GetCurrentMap(path, sizeof(path));
	GetMapDisplayName(path, map, sizeof(map));
	if (map[0] == '\0')
	{
		return null;
	}
	JSONObject from = new JSONObject();
	if (weapon.robot.name[0] != '\0')
	{
		from.SetString("carrier", weapon.robot.name);
	}
	from.SetString("map", map);
	if (weapon.robot.mission[0] != '\0')
	{
		from.SetString("mission", weapon.robot.mission);
	}
	if (weapon.robot.wave >= 1 && weapon.robot.wave <= TITAN_FOUND_WAVE_MAX)
	{
		from.SetInt("wave", weapon.robot.wave);
	}
	LogMessage("kept weapon \"%s\": from %s on %s, mission %s, wave %d", weapon.title, weapon.robot.name[0] != '\0' ? weapon.robot.name : "-", map,
		weapon.robot.mission[0] != '\0' ? weapon.robot.mission : "-", weapon.robot.wave);
	return from;
}

/** Attributes as the event takes them: [{id, value}]. The caller deletes it. */
static stock JSONArray TitanFound_AttrList(const int[] ids, const float[] values, int count)
{
	JSONArray list = new JSONArray();
	for (int i = 0; i < count; i++)
	{
		JSONObject attr = new JSONObject();
		attr.SetInt("id", ids[i]);
		attr.SetFloat("value", values[i]);
		list.Push(attr);
		delete attr;
	}
	return list;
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
	TitanWeaponRarity rarity = view_as<TitanWeaponRarity>(pack.ReadCell());
	int tag = pack.ReadCell();
	Function callback = pack.ReadCell() ? pack.ReadFunction() : INVALID_FUNCTION;
	delete pack;
	bool kept = status == TitanEvent_Applied || status == TitanEvent_Duplicate;
	bool later = !kept && StrEqual(code, TITAN_FOUND_LATER_CODE);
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
		LogMessage("kept weapon of [U:1:%d]: \"%s\" was %s, status %d code %s", account, title, later ? "held for later" : "not saved", status, code[0] != '\0' ? code : "-");
	}
	if (client != 0 && IsClientInGame(client))
	{
		char painted[TITAN_PAINTED_BYTES];
		TitanRarity_Paint(rarity, title, painted, sizeof(painted));
		if (kept)
		{
			Titan_PrintPlain(client, "%s is in your Titan inventory now. Dropping it here does not take it away.", painted);
		}
		else if (later)
		{
			Titan_PrintPlain(client, "%s comes into your Titan inventory a bit later, as this server has given out all it can for now.", painted);
		}
		else
		{
			Titan_PrintPlain(client, "%s could not be saved in your Titan inventory. You can still fight with it here.", painted);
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
