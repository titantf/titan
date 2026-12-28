// The ep1 sword (#934): a world sword next to an anchor entity (Spy's secret
// button). Each RED player can pick it up once; it is then hidden for that
// player only (per-player transmit) and stays visible to everyone else.
// Holding it adds a melee damage bonus against the configured boss for the
// rest of the map, and fires the `sword` signal (Blade Bearers).
//
// Config block "sword": "anchor" (`class:name#hammer`), "model", "boss" (pop
// name), "bonus" (damage multiplier), optional "offset" ("x y z").

#define SWORD_RANGE 72.0
#define SWORD_SOUND "items/gunpickup2.wav"

bool g_bSword;                    // this map has a sword
char g_sSwordAnchor[MVMC_SIG];
char g_sSwordModel[PLATFORM_MAX_PATH];
char g_sSwordBoss[64];
float g_fSwordBonus = 1.0;
float g_vSwordOffset[3];
float g_vSwordAt[3];
int g_iSwordRef = INVALID_ENT_REFERENCE;
bool g_bHasSword[MAXPLAYERS + 1];

void Sword_Config(KeyValues kv)
{
	kv.GetString("anchor", g_sSwordAnchor, sizeof(g_sSwordAnchor));
	kv.GetString("model", g_sSwordModel, sizeof(g_sSwordModel), "models/weapons/c_models/c_claymore/c_claymore.mdl");
	kv.GetString("boss", g_sSwordBoss, sizeof(g_sSwordBoss));
	g_fSwordBonus = kv.GetFloat("bonus", 1.2);
	kv.GetVector("offset", g_vSwordOffset);
	g_bSword = g_sSwordAnchor[0] != '\0';
}

void Sword_OnMapStart()
{
	PrecacheSound(SWORD_SOUND);
}

/** Nobody has the sword: a new map, or a run that starts over with all its goals. */
void Sword_TakeBack()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		g_bHasSword[client] = false;
	}
}

void Sword_OnConfigsExecuted()
{
	Sword_TakeBack();
	if (!g_bSword)
	{
		return;
	}
	PrecacheModel(g_sSwordModel);
	// Map entities exist by now; spawn a moment later so the map's own logic settles.
	CreateTimer(2.0, Sword_Spawn, _, TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(0.25, Sword_Tick, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

void Sword_OnMapEnd()
{
	g_bSword = false;
	g_sSwordAnchor[0] = '\0';
	g_vSwordOffset[0] = 0.0;
	g_vSwordOffset[1] = 0.0;
	g_vSwordOffset[2] = 0.0;
	g_iSwordRef = INVALID_ENT_REFERENCE;
}

void Sword_OnClientPutInServer(int client)
{
	g_bHasSword[client] = false;
	SDKHook(client, SDKHook_OnTakeDamage, Sword_OnTakeDamage);
}

void Sword_OnClientDisconnect(int client)
{
	g_bHasSword[client] = false;
}

/** The anchor entity (`class:name#hammer`, globs allowed), or -1. */
int Sword_FindAnchor()
{
	char pattern[MVMC_SIG], key[MVMC_SIG], cls[64], name[96];
	strcopy(pattern, sizeof(pattern), g_sSwordAnchor);
	if (FindCharInString(pattern, '#') == -1)
	{
		StrCat(pattern, sizeof(pattern), "#*");
	}
	int max = GetMaxEntities();
	for (int ent = MaxClients + 1; ent < max; ent++)
	{
		if (!IsValidEntity(ent) || !GetEntityClassname(ent, cls, sizeof(cls)) || !HasEntProp(ent, Prop_Data, "m_iHammerID"))
		{
			continue;
		}
		GetEntPropString(ent, Prop_Data, "m_iName", name, sizeof(name));
		FormatEx(key, sizeof(key), "%s:%s#%d", cls, name, GetEntProp(ent, Prop_Data, "m_iHammerID"));
		if (Sig_Glob(pattern, key))
		{
			return ent;
		}
	}
	return -1;
}

/** A wave failure restarts the round and removes the sword prop: put it back. */
void Sword_OnRoundStart()
{
	if (g_bSword && EntRefToEntIndex(g_iSwordRef) == INVALID_ENT_REFERENCE)
	{
		CreateTimer(1.0, Sword_Spawn, _, TIMER_FLAG_NO_MAPCHANGE);
	}
}

Action Sword_Spawn(Handle timer)
{
	if (!g_bSword || EntRefToEntIndex(g_iSwordRef) != INVALID_ENT_REFERENCE)
	{
		return Plugin_Stop;
	}
	int anchor = Sword_FindAnchor();
	if (anchor == -1)
	{
		LogError("Sword anchor %s not found on %s", g_sSwordAnchor, g_sMap);
		g_bSword = false;
		return Plugin_Stop;
	}
	float origin[3], mins[3], maxs[3], down[3];
	GetEntPropVector(anchor, Prop_Data, "m_vecAbsOrigin", origin);
	GetEntPropVector(anchor, Prop_Send, "m_vecMins", mins);
	GetEntPropVector(anchor, Prop_Send, "m_vecMaxs", maxs);
	for (int i = 0; i < 3; i++)
	{
		origin[i] += (mins[i] + maxs[i]) * 0.5 + g_vSwordOffset[i];
	}
	// Lay it on the floor under the anchor.
	down = origin;
	down[2] -= 512.0;
	TR_TraceRayFilter(origin, down, MASK_SOLID, RayType_EndPoint, Sword_TraceWorld, anchor);
	TR_GetEndPosition(g_vSwordAt);
	g_vSwordAt[2] += 4.0;

	int prop = CreateEntityByName("prop_dynamic_override");
	if (prop == -1)
	{
		return Plugin_Stop;
	}
	DispatchKeyValue(prop, "model", g_sSwordModel);
	DispatchKeyValue(prop, "solid", "0");
	DispatchKeyValue(prop, "targetname", "titan_mvmc_sword");
	DispatchSpawn(prop);
	float angles[3] = { 0.0, 0.0, 90.0 };
	TeleportEntity(prop, g_vSwordAt, angles, NULL_VECTOR);
	if (HasEntProp(prop, Prop_Send, "m_bGlowEnabled"))
	{
		SetEntProp(prop, Prop_Send, "m_bGlowEnabled", 1);
	}
	// Per-player transmit needs the prop out of the always-transmit set.
	SetEdictFlags(prop, GetEdictFlags(prop) & ~FL_EDICT_ALWAYS);
	SDKHook(prop, SDKHook_SetTransmit, Sword_Transmit);
	g_iSwordRef = EntIndexToEntRef(prop);
	return Plugin_Stop;
}

bool Sword_TraceWorld(int entity, int mask, any anchor)
{
	return entity != anchor && (entity == 0 || entity > MaxClients);
}

Action Sword_Transmit(int entity, int client)
{
	return client > 0 && client <= MaxClients && g_bHasSword[client] ? Plugin_Handled : Plugin_Continue;
}

Action Sword_Tick(Handle timer)
{
	if (!g_bSword)
	{
		return Plugin_Stop;
	}
	if (EntRefToEntIndex(g_iSwordRef) == INVALID_ENT_REFERENCE)
	{
		return Plugin_Continue;
	}
	float pos[3];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_bHasSword[client] || !Mvmc_IsRedHuman(client) || !IsPlayerAlive(client))
		{
			continue;
		}
		GetClientAbsOrigin(client, pos);
		if (GetVectorDistance(pos, g_vSwordAt) > SWORD_RANGE)
		{
			continue;
		}
		g_bHasSword[client] = true;
		EmitSoundToClient(client, SWORD_SOUND);
		Titan_PrintPlain(client, "\x07FFD700You took the sword!\x01 Your melee hits the boss harder for the rest of the mission.");
		Sig_Fire("sword", client);
	}
	return Plugin_Continue;
}

Action Sword_OnTakeDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype, int &weapon, float damageForce[3], float damagePosition[3])
{
	if (!g_bSword || g_sSwordBoss[0] == '\0' || attacker < 1 || attacker > MaxClients || !g_bHasSword[attacker]
		|| weapon == -1 || !IsClientInGame(attacker) || weapon != GetPlayerWeaponSlot(attacker, TFWeaponSlot_Melee)
		|| !Mvmc_IsRobot(victim))
	{
		return Plugin_Continue;
	}
	char name[64];
	GetClientName(victim, name, sizeof(name));
	if (!StrEqual(name, g_sSwordBoss, false))
	{
		return Plugin_Continue;
	}
	damage *= g_fSwordBonus;
	return Plugin_Changed;
}
