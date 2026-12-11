// titan-seasonal: winter snow and fog (legacy titan/event/winter/snow/* and
// the snow visibility check of titan/event.sp OnPlayerRunCmd). `!snow`
// (and aliases) toggles the `snow` game setting and creates / removes the
// snow attached to the player: snowflakes in Christmas phase 2 and snow dust
// for all of Christmas. The flakes only render when the sky is above the
// player (checked every 0.25 s instead of every tick). The legacy automatic
// spawn / round hooks were already disabled in core.sp and are not ported.

#define SNOW_MODEL "particle/snow.vmt"

int g_iSnowFlake[MAXPLAYERS + 1][3];
int g_iSnowDust[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };

static const float g_flFlakeHeight[3] = { 20.0, 85.0, 160.0 };
static const char g_sFlakeSpread[3][] = { "100", "300", "200" };
static const char g_sFlakeSpreadSpeed[3][] = { "100", "200", "300" };
static const char g_sFlakeSpeed[3][] = { "25", "50", "75" };
static const char g_sFlakeStart[3][] = { "1", "2", "1" };
static const char g_sFlakeRate[3][] = { "125", "200", "250" };

void Winter_Init()
{
	for (int client = 0; client <= MaxClients; client++)
	{
		for (int i = 0; i < 3; i++)
		{
			g_iSnowFlake[client][i] = INVALID_ENT_REFERENCE;
		}
	}
	static const char aliases[][] = { "sm_snow", "sm_hidesnow", "sm_togglesnow", "sm_fog", "sm_hidefog", "sm_togglefog" };
	for (int i = 0; i < sizeof(aliases); i++)
	{
		RegConsoleCmd(aliases[i], Command_SnowFog, "Toggle snow and fog");
	}
	CreateTimer(0.25, Timer_SnowVisibility, _, TIMER_REPEAT);
}

public Action Command_SnowFog(int client, int args)
{
	if (client == 0)
	{
		Seasonal_Reply(client, "This command can only be run by players.");
		return Plugin_Handled;
	}
	g_bSnowSetting[client] = !g_bSnowSetting[client];
	if (g_bApi)
	{
		TitanAPI_SetSetting(client, "snow", g_bSnowSetting[client] ? 1 : 0);
	}
	if (g_bSnowSetting[client])
	{
		Seasonal_Reply(client, "Snow and fog are now visible.");
		Winter_CreateSnow(client);
	}
	else
	{
		Seasonal_Reply(client, "Snow and fog are no longer visible.");
		Winter_KillSnow(client);
	}
	return Plugin_Handled;
}

int Winter_Smokestack(const char[] spread, const char[] spreadSpeed, const char[] speed, const char[] startSize,
	const char[] endSize, const char[] rate, const char[] material, const char[] amount)
{
	int entity = CreateEntityByName("env_smokestack");
	if (entity <= MaxClients)
	{
		return -1;
	}
	DispatchKeyValue(entity, "BaseSpread", spread);
	DispatchKeyValue(entity, "SpreadSpeed", spreadSpeed);
	DispatchKeyValue(entity, "Speed", speed);
	DispatchKeyValue(entity, "StartSize", startSize);
	DispatchKeyValue(entity, "EndSize", endSize);
	DispatchKeyValue(entity, "Rate", rate);
	DispatchKeyValue(entity, "RenderColor", "255 255 255");
	DispatchKeyValue(entity, "RenderAmt", amount);
	DispatchKeyValue(entity, "SmokeMaterial", material);
	return entity;
}

void Winter_CreateSnow(int client)
{
	if (!Seasonal_IsHuman(client) || !IsPlayerAlive(client))
	{
		return;
	}
	Winter_KillSnow(client);
	float origin[3];
	GetEntPropVector(client, Prop_Send, "m_vecOrigin", origin);
	if (Holiday_Active(Holiday_ChristmasPhase2))
	{
		for (int i = 0; i < 3; i++)
		{
			if (!Titan_CanSpawnEntity())
			{
				break;
			}
			int flake = Winter_Smokestack(g_sFlakeSpread[i], g_sFlakeSpreadSpeed[i], g_sFlakeSpeed[i], g_sFlakeStart[i], "1",
				g_sFlakeRate[i], SNOW_MODEL, "200");
			if (flake == -1)
			{
				continue;
			}
			DispatchKeyValue(flake, "JetLength", "200");
			DispatchKeyValue(flake, "Twist", "1");
			DispatchKeyValue(flake, "RenderMode", "18");
			DispatchKeyValue(flake, "Angles", "180 0 0");
			DispatchSpawn(flake);
			ActivateEntity(flake);
			float pos[3];
			pos = origin;
			pos[2] += g_flFlakeHeight[i];
			TeleportEntity(flake, pos, NULL_VECTOR, NULL_VECTOR);
			SetVariantString("!activator");
			AcceptEntityInput(flake, "SetParent", client);
			AcceptEntityInput(flake, "TurnOn");
			g_iSnowFlake[client][i] = EntIndexToEntRef(flake);
		}
	}
	if (Holiday_Active(Holiday_Christmas) && Titan_CanSpawnEntity())
	{
		int dust = Winter_Smokestack("100", "70", "7", "200", "2", "1", "particle/particle_smokegrenade1.vmt", "135");
		if (dust != -1)
		{
			DispatchKeyValue(dust, "WindAngle", "-90 180 -90");
			DispatchKeyValue(dust, "WindSpeed", "15");
			DispatchKeyValue(dust, "JetLength", "300");
			DispatchKeyValue(dust, "Twist", "20");
			DispatchSpawn(dust);
			TeleportEntity(dust, origin, NULL_VECTOR, NULL_VECTOR);
			SetVariantString("!activator");
			AcceptEntityInput(dust, "SetParent", client);
			AcceptEntityInput(dust, "TurnOn");
			g_iSnowDust[client] = EntIndexToEntRef(dust);
		}
		Winter_CreateFog(client);
	}
}

/** Legacy CreateFog + SetFogController "SFog". */
void Winter_CreateFog(int client)
{
	int fog = FindEntityByClassname(-1, "env_fog_controller");
	if (fog == -1)
	{
		fog = CreateEntityByName("env_fog_controller");
	}
	if (fog <= MaxClients)
	{
		return;
	}
	DispatchKeyValue(fog, "targetname", "SFog");
	DispatchKeyValue(fog, "fogenable", "1");
	DispatchKeyValue(fog, "spawnflags", "1");
	DispatchKeyValue(fog, "fogblend", "0");
	DispatchKeyValue(fog, "fogcolor", "221 249 241");
	DispatchKeyValue(fog, "fogcolor2", "221 249 241");
	DispatchKeyValueFloat(fog, "fogstart", -100.0);
	DispatchKeyValueFloat(fog, "fogend", 500.0);
	DispatchKeyValueFloat(fog, "fogmaxdensity", 0.10);
	DispatchSpawn(fog);
	AcceptEntityInput(fog, "TurnOn");
	SetVariantString("SFog");
	AcceptEntityInput(client, "SetFogController");
}

void Winter_KillSnow(int client)
{
	if (client <= 0 || client > MaxClients)
	{
		return;
	}
	int dust = EntRefToEntIndex(g_iSnowDust[client]);
	if (dust > MaxClients && IsValidEntity(dust))
	{
		RemoveEntity(dust);
	}
	g_iSnowDust[client] = INVALID_ENT_REFERENCE;
	for (int i = 0; i < 3; i++)
	{
		int flake = EntRefToEntIndex(g_iSnowFlake[client][i]);
		if (flake > MaxClients && IsValidEntity(flake))
		{
			RemoveEntity(flake);
		}
		g_iSnowFlake[client][i] = INVALID_ENT_REFERENCE;
	}
}

public bool Trace_DontHitSelf(int entity, int mask, any data)
{
	return entity != data;
}

/** Flakes are visible only under the sky (legacy OnPlayerRunCmd trace straight up). */
public Action Timer_SnowVisibility(Handle timer)
{
	if (!Holiday_Active(Holiday_ChristmasPhase2))
	{
		return Plugin_Continue;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Seasonal_IsHuman(client) || !IsPlayerAlive(client) || EntRefToEntIndex(g_iSnowFlake[client][0]) <= MaxClients)
		{
			continue;
		}
		float eyes[3], up[3];
		GetClientEyePosition(client, eyes);
		up[0] = -90.0;
		TR_TraceRayFilter(eyes, up, MASK_SOLID, RayType_Infinite, Trace_DontHitSelf, client);
		if (!TR_DidHit())
		{
			continue;
		}
		char surface[64];
		TR_GetSurfaceName(null, surface, sizeof(surface));
		bool sky = StrEqual(surface, "TOOLS/TOOLSSKYBOX") || StrEqual(surface, "TOOLS/TOOLSSKYBOX2D");
		for (int i = 0; i < 3; i++)
		{
			int flake = EntRefToEntIndex(g_iSnowFlake[client][i]);
			if (flake > MaxClients && IsValidEntity(flake))
			{
				DispatchKeyValue(flake, "RenderColor", sky ? "255 255 255" : "0 0 0");
				DispatchKeyValue(flake, "RenderAmt", sky ? "135" : "0");
			}
		}
	}
	return Plugin_Continue;
}
