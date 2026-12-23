// Seats: finding, taking and leaving one, spawning a vehicle, and where players stand.

/** A player on foot: out of a vehicle they are stuck in, and into a free seat close by with duck + special attack. */
void LookForSeat(int client, int buttons)
{
	float fOrigin[3];
	GetClientAbsOrigin(client, fOrigin);

	if (TF2_IsPlayerStuckInVehicle(client, fOrigin))
	{
		fOrigin[2] += 10.0;
		TeleportEntity(client, fOrigin, NULL_VECTOR, NULL_VECTOR);
	}

	if (!(buttons & IN_ATTACK3) || !(buttons & IN_DUCK) || !(GetEntityFlags(client) & FL_DUCKING)
		|| g_fPlayerData[client][1] > GetGameTime())
	{
		return;
	}

	int index = -1;
	while ((index = FindEntityByClassname(index, "prop_physics")) != -1)
	{
		if (!TF2_IsEntityVehicle(index))
		{
			continue;
		}
		for (int i = 1; i <= SEATS; i++)
		{
			if (g_iVehicleData[index][i] != 0)
			{
				continue;
			}
			float fSeat[3];
			TF2_GetVehicleSeatPosition(index, i, fSeat);
			if (GetVectorDistance(fSeat, fOrigin) < 65.0)
			{
				TF2_SetClientEnterSeat(client, index, i);
				g_fPlayerData[client][1] = GetGameTime() + ENTER_VEHICLE_CD;
				return;
			}
		}
	}
}

bool IsValidClient(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client);
}

bool TF2_IsEntityVehicle(int entity)
{
	if (entity <= MaxClients || entity >= MAX_HOOK_ENTITIES || !IsValidEntity(entity))
	{
		return false;
	}
	char szModel[64];
	GetEntPropString(entity, Prop_Data, "m_ModelName", szModel, sizeof(szModel));
	for (int i = 0; i < sizeof(g_strVehicleModel); i++)
	{
		if (StrEqual(szModel, g_strVehicleModel[i]))
		{
			return true;
		}
	}
	return false;
}

/** The entity index of the new vehicle, -1 when the server has no room for it. */
int TF2_SpawnVehicle(int client, int type)
{
	int iVehicle = CreateEntityByName("prop_physics_override");
	if (iVehicle <= MaxClients || iVehicle >= MAX_HOOK_ENTITIES || !IsValidEntity(iVehicle))
	{
		return -1;
	}
	SetEntProp(iVehicle, Prop_Send, "m_nSolidType", 6);
	SetEntProp(iVehicle, Prop_Data, "m_nSolidType", 6);

	char strName[128];
	FormatEx(strName, sizeof(strName), "TF2Vehicle%i", iVehicle);
	DispatchKeyValue(iVehicle, "targetname", strName);
	DispatchKeyValue(iVehicle, "model", g_strVehicleModel[type]);

	float fOrigin[3];
	GetClientEyePosition(client, fOrigin);
	DispatchKeyValueVector(iVehicle, "origin", fOrigin);
	DispatchSpawn(iVehicle);
	return iVehicle;
}

void TF2_GetVehicleSeatPosition(int entity, int seatNum, float fSeat[3])
{
	float fOrigin[3], fAngle[3];
	GetEntPropVector(entity, Prop_Send, "m_vecOrigin", fOrigin);
	GetEntPropVector(entity, Prop_Send, "m_angRotation", fAngle);
	fOrigin[2] -= 25.0;

	if (seatNum >= 3)
	{
		// The back seats: first 38 units backwards.
		fAngle[0] *= -1.0;
		fAngle[1] += 180.0;
		AnglesNormalize(fAngle);
		GetPointAimPosition(fOrigin, fAngle, 38.0, fOrigin);
	}
	// Seats 1 and 3 are on the left, 2 and 4 on the right.
	bool bLeft = seatNum == 1 || seatNum == 3;
	fAngle[0] = bLeft ? -fAngle[2] : fAngle[2];
	fAngle[1] += bLeft ? 90.0 : 270.0;
	AnglesNormalize(fAngle);
	GetPointAimPosition(fOrigin, fAngle, 18.0, fSeat);
}

void TF2_SetClientEnterSeat(int client, int entity, int seatNum)
{
	g_iVehicleData[entity][seatNum] = GetClientUserId(client);
	g_iPlayerInVehicle[client][0] = seatNum;
	g_iPlayerInVehicle[client][1] = EntIndexToEntRef(entity);
	g_iPlayerInVehicle[client][2] = INVALID_ENT_REFERENCE;
	g_fPlayerData[client][0] = 0.0;

	if (seatNum == 1)
	{
		AcceptEntityInput(entity, "EnableDamageForces");
	}
	if (g_hSeatMode.IntValue != 1)
	{
		return;
	}

	int iSeat = CreateEntityByName("info_target");
	if (iSeat <= MaxClients || !IsValidEntity(iSeat))
	{
		return;
	}
	float fSeat[3];
	TF2_GetVehicleSeatPosition(entity, seatNum, fSeat);
	fSeat[2] += g_fPlayerData[client][6];

	DispatchSpawn(iSeat);
	SetEntPropVector(iSeat, Prop_Send, "m_vecOrigin", fSeat);
	SetVariantString("!activator");
	AcceptEntityInput(iSeat, "SetParent", entity);

	SetEntPropVector(client, Prop_Send, "m_vecOrigin", fSeat);
	SetVariantString("!activator");
	AcceptEntityInput(client, "SetParent", iSeat);
	g_iPlayerInVehicle[client][2] = EntIndexToEntRef(iSeat);
}

/** Takes a client index, never a user id. Nothing happens for 0 or for a player in no vehicle. */
void TF2_SetClientLeaveSeat(int client)
{
	if (client <= 0 || client > MaxClients || g_iPlayerInVehicle[client][0] == 0)
	{
		return;
	}
	int iVehicle = EntRefToEntIndex(g_iPlayerInVehicle[client][1]);
	if (iVehicle > MaxClients && iVehicle < MAX_HOOK_ENTITIES)
	{
		g_iVehicleData[iVehicle][g_iPlayerInVehicle[client][0]] = 0;
	}
	int iSeat = EntRefToEntIndex(g_iPlayerInVehicle[client][2]);
	ClearSeat(client);
	g_fPlayerData[client][0] = 0.0;

	bool bInGame = IsClientInGame(client);
	if (iSeat > MaxClients && IsValidEntity(iSeat))
	{
		if (bInGame)
		{
			AcceptEntityInput(client, "ClearParent");
		}
		AcceptEntityInput(iSeat, "ClearParent");
		AcceptEntityInput(iSeat, "Kill");
	}
	if (bInGame)
	{
		// Stand up straight again.
		float fAngle[3];
		GetClientAbsAngles(client, fAngle);
		fAngle[2] = 0.0;
		TeleportEntity(client, NULL_VECTOR, fAngle, NULL_VECTOR);
	}
}

void ClearSeat(int client)
{
	g_iPlayerInVehicle[client][0] = 0;
	g_iPlayerInVehicle[client][1] = INVALID_ENT_REFERENCE;
	g_iPlayerInVehicle[client][2] = INVALID_ENT_REFERENCE;
}

bool TF2_IsPlayerStuckInVehicle(int client, const float fOrigin[3])
{
	float fMin[3], fMax[3];
	GetClientMins(client, fMin);
	GetClientMaxs(client, fMax);
	TR_TraceHullFilter(fOrigin, fOrigin, fMin, fMax, MASK_PLAYERSOLID, Filter_NoPlayers);
	return TF2_IsEntityVehicle(TR_GetEntityIndex());
}

public bool Filter_NoPlayers(int entity, int contentsMask)
{
	return entity > MaxClients;
}

/** The point `fDistance` units along `fAngle`, or the wall before it. */
void GetPointAimPosition(const float fStart[3], const float fAngle[3], float fDistance, float fResult[3])
{
	float fEnd[3], fForward[3];
	Handle hTrace = TR_TraceRayFilterEx(fStart, fAngle, MASK_SOLID, RayType_Infinite, Filter_WorldOnly);
	bool bHit = TR_DidHit(hTrace);
	TR_GetEndPosition(fEnd, hTrace);
	delete hTrace;

	if (bHit && GetVectorDistance(fStart, fEnd) <= fDistance)
	{
		fResult = fEnd;
		return;
	}
	GetAngleVectors(fAngle, fForward, NULL_VECTOR, NULL_VECTOR);
	ScaleVector(fForward, fDistance);
	AddVectors(fStart, fForward, fResult);
}

public bool Filter_WorldOnly(int entity, int contentsMask)
{
	return !IsValidEntity(entity);
}

int GetClientAimEntity(int client)
{
	float fOrigin[3], fAngles[3];
	GetClientEyePosition(client, fOrigin);
	GetClientEyeAngles(client, fAngles);
	Handle hTrace = TR_TraceRayFilterEx(fOrigin, fAngles, MASK_SOLID, RayType_Infinite, Filter_NotSelf, client);
	int iEntity = TR_DidHit(hTrace) ? TR_GetEntityIndex(hTrace) : -1;
	delete hTrace;
	return iEntity > 0 && IsValidEntity(iEntity) ? iEntity : -1;
}

public bool Filter_NotSelf(int entity, int contentsMask, any data)
{
	return data != entity;
}

void AnglesNormalize(float vAngles[3])
{
	while (vAngles[0] > 89.0)
	{
		vAngles[0] -= 360.0;
	}
	while (vAngles[0] < -89.0)
	{
		vAngles[0] += 360.0;
	}
	while (vAngles[1] > 180.0)
	{
		vAngles[1] -= 360.0;
	}
	while (vAngles[1] < -180.0)
	{
		vAngles[1] += 360.0;
	}
}
