// titan-effects: item trails (legacy titan/item/type/trail.sp, the trail parts
// of titan/item/function/event.sp and titan/event.sp: spawn, death, cloak).
// The trail item's function is the sprite material ("...vmt").

/** Material of the spawned trail (to respawn it when the equipped one changes). */
char g_sTrailActive[MAXPLAYERS + 1][PLATFORM_MAX_PATH];

void Trail_Init()
{
	HookEvent("player_spawn", Event_TrailSpawn);
	HookEvent("player_death", Event_TrailDeath);
}

/** Only real material paths (the function comes from the item catalogue). */
static bool Trail_IsValidMaterial(const char[] material)
{
	int len = strlen(material);
	if (len < 5 || StrContains(material, "..") != -1 || StrContains(material, ".vmt") == -1)
	{
		return false;
	}
	for (int i = 0; i < len; i++)
	{
		int c = material[i];
		if (!(IsCharAlpha(c) || IsCharNumeric(c) || c == '_' || c == '-' || c == '/' || c == '.'))
		{
			return false;
		}
	}
	return true;
}

void Trail_Schedule(int client)
{
	if (g_sTrail[client][0] != '\0')
	{
		CreateTimer(0.1, Timer_Trail, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_Trail(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (Effects_IsHuman(client) && IsPlayerAlive(client) && g_sTrail[client][0] != '\0'
		&& EntRefToEntIndex(g_iTrail[client]) <= MaxClients) // also when the map's cleanup took it
	{
		Trail_Equip(client);
	}
	return Plugin_Stop;
}

public void Event_TrailSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (Effects_IsHuman(client) && IsPlayerAlive(client)
		&& !GetEntProp(client, Prop_Send, "m_bInUpgradeZone"))
	{
		Trail_Schedule(client);
	}
}

public void Event_TrailDeath(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (Effects_IsHuman(client))
	{
		Trail_Remove(client);
	}
}

/** Equip/unequip from the loadout (legacy Client_EquipLoadouts / Client_UnequipLoadouts). */
void Trail_OnLoadoutChanged(int client)
{
	if (!Effects_IsHuman(client))
	{
		return;
	}
	if (g_iTrail[client] != INVALID_ENT_REFERENCE && !StrEqual(g_sTrailActive[client], g_sTrail[client]))
	{
		Trail_Remove(client);
	}
	int trail = EntRefToEntIndex(g_iTrail[client]);
	if (trail > MaxClients)
	{
		Paint_Apply(trail, g_sTrailPaint[client]);
	}
	if (IsPlayerAlive(client))
	{
		Trail_Schedule(client);
	}
}

bool Trail_Equip(int client)
{
	if (!IsPlayerAlive(client) || Effects_IsGhost(client) || Titan_IsHidden(client))
	{
		return false;
	}
	int trail = Trail_Create(client, g_sTrail[client], g_sTrailPaint[client]);
	if (trail == -1)
	{
		return false;
	}
	g_iTrail[client] = EntIndexToEntRef(trail);
	strcopy(g_sTrailActive[client], sizeof(g_sTrailActive[]), g_sTrail[client]);
	SDKHook(trail, SDKHook_SetTransmit, Hook_TrailTransmit);
	return true;
}

/**
 * Legacy Store_EquipTrail: env_spritetrail of `material` in the colour of
 * `paint` (paint.sp), parented to the player, or -1. The caller hooks who sees
 * it (disguise.sp makes one as well).
 */
int Trail_Create(int client, const char[] material, const char[] paint)
{
	if (!Trail_IsValidMaterial(material) || !Titan_CanSpawnEntity())
	{
		return -1;
	}
	int trail = CreateEntityByName("env_spritetrail");
	if (!Titan_IsValidEnt(trail))
	{
		return -1;
	}
	if (!IsModelPrecached(material))
	{
		PrecacheModel(material);
	}
	DispatchKeyValueFloat(trail, "lifetime", 1.0);
	DispatchKeyValueFloat(trail, "endwidth", 6.0);
	DispatchKeyValueFloat(trail, "startwidth", 15.0);
	DispatchKeyValue(trail, "spritename", material);
	DispatchKeyValue(trail, "renderamt", "255");
	DispatchKeyValue(trail, "rendercolor", "255 255 255 255");
	DispatchKeyValue(trail, "rendermode", "5");
	DispatchSpawn(trail);
	Visible_SetMaterial(trail, material);
	Paint_Apply(trail, paint);

	float origin[3];
	GetClientAbsOrigin(client, origin);
	origin[2] += 10.0;
	TeleportEntity(trail, origin, NULL_VECTOR, NULL_VECTOR);
	Titan_SetParent(client, trail);
	SetEntPropFloat(trail, Prop_Send, "m_flTextureRes", 0.05);
	return trail;
}

/** Legacy Store_RemoveTrail. */
void Trail_Remove(int client)
{
	int trail = EntRefToEntIndex(g_iTrail[client]);
	g_iTrail[client] = INVALID_ENT_REFERENCE;
	g_sTrailActive[client][0] = '\0';
	if (trail > MaxClients && IsValidEntity(trail))
	{
		SDKUnhook(trail, SDKHook_SetTransmit, Hook_TrailTransmit);
		RemoveEntity(trail);
	}
}
