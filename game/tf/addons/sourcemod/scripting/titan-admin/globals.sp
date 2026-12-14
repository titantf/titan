// titan-admin: shared state and helpers.

#define SBPP_LIBRARY "sourcebans++"

bool g_bApi;
bool g_bSbpp;

bool Admin_IsHuman(int client)
{
#if defined TITAN_LIVETEST
	if (client > 0 && client <= MaxClients && IsClientInGame(client) && Admin_IsLivetestPlayer(client))
	{
		return true;
	}
#endif
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

/**
 * `admin.*` events need the `admin` capability (official servers only, §9.2).
 * The bootstrap `server` section tells which this server has.
 */
#if defined TITAN_LIVETEST
/** A bot titan-api gave a live-test SteamID64 (titan_livetest_player): treated as a human. */
bool Admin_IsLivetestPlayer(int client)
{
	char steamId[32];
	return g_bApi && IsFakeClient(client) && TitanAPI_GetSteamId64(client, steamId, sizeof(steamId));
}
#endif

bool Admin_CanEmit()
{
	if (!g_bApi)
	{
		return false;
	}
	int count;
	if (TitanAPI_GetServerInt("server.capabilities.length", count))
	{
		char path[48], value[16];
		for (int i = 0; i < count; i++)
		{
			FormatEx(path, sizeof(path), "server.capabilities.%d", i);
			if (TitanAPI_GetServerString(path, value, sizeof(value)) && StrEqual(value, "admin"))
			{
				return true;
			}
		}
		return false;
	}
	char trust[16];
	return TitanAPI_GetServerString("server.trust", trust, sizeof(trust)) && StrEqual(trust, "official");
}


/** Legacy GetClientPointVisible: entity the client looks at within `distance` (in 50-unit steps). */
int Admin_GetAimEntity(int client, float distance)
{
	float origin[3], angles[3], end[3];
	GetClientEyePosition(client, origin);
	GetClientEyeAngles(client, angles);
	Handle trace = TR_TraceRayFilterEx(origin, angles, MASK_ALL, RayType_Infinite, Admin_TraceIgnore, client);
	TR_GetEndPosition(end, trace);
	int hit = TR_GetEntityIndex(trace);
	int result = -1;
	if (TR_DidHit(trace) && hit != client && GetVectorDistance(origin, end) / 50.0 <= distance)
	{
		result = hit;
	}
	delete trace;
	return result;
}

public bool Admin_TraceIgnore(int entity, int contentsMask, any ignore)
{
	return entity != ignore;
}
