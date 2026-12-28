// titan-supply: TitanSupply_PullLoot, the Cash Magnet of titan-consumables
// (titantf/titan#269). It only moves floor pickups (floor.sp) toward a player.
// Nothing is granted here: a pickup that reaches the player is collected by its
// own touch hook, which reports it once as economy.loot like any other. What
// the player could not pick up by walking over it stays where it is.
// Fragments, item drops and supply chests need [RELOAD] and are never moved.

#define MAGNET_LIFT 8.0  // the sight line starts a little above the floor
#define MAGNET_CHEST 30.0 // height on the player the loot flies to

/** This plugin made the pickup (never one of the map), it is still there and `client` could grab it now. */
static bool Magnet_CanPull(int entity, int client)
{
	if (!Titan_IsValidEnt(entity) || entity >= TITAN_ENTITY_SLOTS || g_iFloorLoot[entity] != EntIndexToEntRef(entity)
		|| Floor_Doomed(entity) || !Floor_CanPickup(entity, client))
	{
		return false;
	}
	// Medals stay on the floor at the hourly medal cap (Hook_BadgeTouch).
	char model[PLATFORM_MAX_PATH];
	GetEntPropString(entity, Prop_Data, "m_ModelName", model, sizeof(model));
	return !StrEqual(model, MDL_BADGEDROP, false) || g_iLootSource[entity] == SOURCE_PINATA || !Loot_MedalsPaused(client);
}

public any Native_PullLoot(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	float radius = GetNativeCell(2);
	float step = GetNativeCell(3);
	if (client < 1 || client > MaxClients || !IsClientInGame(client) || !IsPlayerAlive(client) || !Util_IsLootTime())
	{
		return 0;
	}
	float goal[3], pos[3], from[3], move[3];
	GetClientAbsOrigin(client, goal);
	goal[2] += MAGNET_CHEST;
	int pulled = 0;
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "tf_halloween_pickup")) != -1)
	{
		if (!Magnet_CanPull(entity, client))
		{
			continue;
		}
		GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", pos);
		float distance = GetVectorDistance(pos, goal);
		if (distance > radius)
		{
			continue;
		}
		from = pos;
		from[2] += MAGNET_LIFT;
		TR_TraceRayFilter(from, goal, MASK_SOLID_BRUSHONLY, RayType_EndPoint, Trace_WorldOnly);
		if (TR_DidHit())
		{
			continue; // not through walls
		}
		if (distance <= step)
		{
			pos = goal;
		}
		else
		{
			MakeVectorFromPoints(pos, goal, move);
			ScaleVector(move, step / distance);
			AddVectors(pos, move, pos);
		}
		// The small upward speed takes a pickup at rest off the floor, so it falls again when the pull stops.
		TeleportEntity(entity, pos, NULL_VECTOR, view_as<float>({ 0.0, 0.0, 20.0 }));
		pulled++;
	}
	return pulled;
}
