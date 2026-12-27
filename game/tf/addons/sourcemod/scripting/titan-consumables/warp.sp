// titan-consumables: Random Teleport (titantf/titan#1340). The user lands next
// to a random living player, teammate or enemy, never one standing in a spawn
// room (inside a func_respawnroom, or a robot under its MvM spawn shield).
// The landing spot is a free player-sized space beside the target, in its
// line of sight and over ground, so nobody ends up stuck in a wall or in
// another player. Refused (not spent) while dead, off RED/BLU, during a
// Space Warp or in setup time, when a spawn may be locked (#2459); refunded when
// no player has a free spot next to them. Giants land further away (#2630).
// Normal servers and MvM only (Slots_ModeAllows).

#define WARP_RADIUS 64.0 // between two players of normal size, who are WARP_WIDTH wide
#define WARP_WIDTH 48.0
#define WARP_TRIES 8

/** Inside the box of any func_respawnroom (a room that is off for now still counts). */
bool Warp_InSpawnRoom(int client)
{
	float pos[3], origin[3], mins[3], maxs[3];
	GetClientAbsOrigin(client, pos);
	int room = -1;
	while ((room = FindEntityByClassname(room, "func_respawnroom")) != -1)
	{
		GetEntPropVector(room, Prop_Data, "m_vecAbsOrigin", origin);
		GetEntPropVector(room, Prop_Data, "m_vecMins", mins);
		GetEntPropVector(room, Prop_Data, "m_vecMaxs", maxs);
		if (pos[0] >= origin[0] + mins[0] && pos[0] <= origin[0] + maxs[0] && pos[1] >= origin[1] + mins[1]
			&& pos[1] <= origin[1] + maxs[1] && pos[2] >= origin[2] + mins[2] - 16.0 && pos[2] <= origin[2] + maxs[2])
		{
			return true;
		}
	}
	return false;
}

/** A player the user may land next to. */
static bool Warp_IsTarget(int client, int target)
{
	return target != client && Cons_IsValid(target) && IsPlayerAlive(target) && GetClientTeam(target) >= 2
		&& !TF2_IsPlayerInCondition(target, TFCond_UberchargedHidden) // MvM robots in their spawn
		&& !Player_IsTeleporting(target) && !Warp_InSpawnRoom(target);
}

public bool Warp_TraceBlockers(int entity, int contentsMask, any client)
{
	return entity != client; // the map, props and every other player
}

public bool Warp_TraceWorld(int entity, int contentsMask, any data)
{
	return entity == 0 || entity > MaxClients;
}

/** A free spot beside `target` for `client`'s hull, seen from the target and over ground. */
static bool Warp_FindSpot(int client, int target, float spot[3])
{
	float base[3], eye[3], mins[3], maxs[3], other[3], start[3], below[3];
	GetClientAbsOrigin(target, base);
	GetClientMins(client, mins);
	GetClientMaxs(client, maxs);
	GetClientMaxs(target, other);
	float size = (maxs[0] + other[0]) / WARP_WIDTH; // 1.0 = both of normal size
	if (size < 1.0)
	{
		size = 1.0;
	}
	eye = base;
	eye[2] += 40.0;
	float first = GetRandomFloat(0.0, 360.0);
	for (int i = 0; i < WARP_TRIES; i++)
	{
		float yaw = DegToRad(first + 360.0 / WARP_TRIES * i);
		spot[0] = base[0] + Cosine(yaw) * WARP_RADIUS * size;
		spot[1] = base[1] + Sine(yaw) * WARP_RADIUS * size;
		spot[2] = base[2] + 8.0 * size;
		start = spot;
		start[2] += 32.0;
		TR_TraceRayFilter(eye, start, MASK_PLAYERSOLID, RayType_EndPoint, Warp_TraceWorld, 0);
		if (TR_DidHit())
		{
			continue; // a wall between the target and the spot
		}
		TR_TraceHullFilter(spot, spot, mins, maxs, MASK_PLAYERSOLID, Warp_TraceBlockers, client);
		if (TR_DidHit())
		{
			continue;
		}
		below = spot;
		below[2] -= 96.0;
		TR_TraceRayFilter(spot, below, MASK_PLAYERSOLID, RayType_EndPoint, Warp_TraceWorld, 0);
		if (TR_DidHit())
		{
			return true;
		}
	}
	return false;
}

/** Refusals before the consume: the Random Teleport is not spent. */
bool Warp_CheckUsable(int client)
{
	if (!IsPlayerAlive(client))
	{
		Titan_PrintPlain(client, "\x07FF4040You must be alive to use this. The item was not consumed.");
	}
	else if (GetClientTeam(client) < 2)
	{
		Titan_PrintPlain(client, "\x07FF4040Join a team first. The item was not consumed.");
	}
	else if (Player_IsTeleporting(client))
	{
		Titan_PrintPlain(client, "\x07FF4040You are already phasing away. The item was not consumed.");
	}
	else if (!Gamemode_IsMvM() && GameRules_GetProp("m_bInSetup") != 0)
	{
		Titan_PrintPlain(client, "\x07FF4040Wait until the setup time is over. The item was not consumed.");
	}
	else
	{
		for (int target = 1; target <= MaxClients; target++)
		{
			if (Warp_IsTarget(client, target))
			{
				return true;
			}
		}
		Titan_PrintPlain(client, "\x07FF4040Nobody to teleport to: every other player is dead or in a spawn room. The item was not consumed.");
	}
	return false;
}

/** Applied consume: next to a random player outside the spawn rooms. False = refund. */
bool Warp_Apply(int client)
{
	if (!IsPlayerAlive(client) || GetClientTeam(client) < 2 || Player_IsTeleporting(client))
	{
		return false;
	}
	int targets[MAXPLAYERS + 1];
	int count = 0;
	for (int target = 1; target <= MaxClients; target++)
	{
		if (Warp_IsTarget(client, target))
		{
			targets[count++] = target;
		}
	}
	float spot[3];
	while (count > 0)
	{
		int pick = GetRandomInt(0, count - 1);
		int target = targets[pick];
		targets[pick] = targets[--count];
		if (!Warp_FindSpot(client, target, spot))
		{
			continue;
		}
		float from[3], to[3], angles[3];
		GetClientAbsOrigin(client, from);
		GetClientAbsOrigin(target, to);
		SubtractVectors(to, spot, angles);
		GetVectorAngles(angles, angles);
		angles[0] = 0.0;
		angles[2] = 0.0;
		from[2] += 40.0;
		Cons_Particle(from, PRTCL_DISAPPEAR, 3.0);
		EmitAmbientSound(SOUND_DISAPPEAR, from, client);
		float still[3];
		TeleportEntity(client, spot, angles, still);
		float land[3];
		land = spot;
		land[2] += 40.0;
		Cons_Particle(land, PRTCL_APPEAR, 3.0);
		EmitAmbientSound(SOUND_APPEAR, land, client);
		char name[TITAN_CHAT_NAME_BYTES], other[TITAN_CHAT_NAME_BYTES];
		TitanChat_StyledName(client, name, sizeof(name));
		TitanChat_StyledName(target, other, sizeof(other));
		bool mate = GetClientTeam(target) == GetClientTeam(client);
		Titan_PrintPlainAll("%s used a \x07A35BFFRandom Teleport\x01 and landed next to %s%s\x01!", name, other, mate ? "" : " \x07FF4040(enemy)");
		LogMessage("Random Teleport: %L landed next to %L (%s)", client, target, mate ? "teammate" : "enemy");
		return true;
	}
	return false;
}
