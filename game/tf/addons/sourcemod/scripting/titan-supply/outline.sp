// The coloured glow of world loot (#146): one stock tf_glow per prop, in place
// of the bonemerged copy of the model whose outline had a fixed colour, so
// loot costs no extra entity. Supply drops, chests, faucets, vaults, fragments
// and item drops glow for every living player within
// `titan_supply_glow_distance`, and at the prompt's distance while aimed at. The
// user of a Loot Radar (radar.sp) sees them all.
// Oddities are there to be found: they glow only while aimed at.
//
// tf_glow is sent to every client. Its SetTransmit hook is asked only while
// the always-transmit flag is off (as in include/titan/ground-weapon.inc).

static ConVar g_cvGlowColor;
static ConVar g_cvGlowDistance;

void Outline_Init()
{
	g_cvGlowColor = CreateConVar("titan_supply_glow_color", "255 215 0 255",
		"Glow colour of supply drops, chests, faucets, vaults, fragments, item drops and oddities (red green blue alpha, 0 to 255 each)");
	g_cvGlowDistance = CreateConVar("titan_supply_glow_distance", "1500",
		"Distance in units from which a player sees the glow of loot on the ground, also through walls; 0 shows it only while they aim at it", _, true, 0.0);
	CreateTimer(1.0, Timer_OutlineFlags, _, TIMER_REPEAT);
}

/** Give loot prop `owner` its glow; `transmit` decides who sees it. */
void Outline_Create(int owner, const float pos[3], SDKHookCB transmit)
{
	int glow = CreateEntityByName("tf_glow");
	if (!Titan_IsValidEnt(glow))
	{
		return;
	}
	// tf_glow finds its target by name as it spawns, and several drops share
	// one name: the prop gets its own for that moment.
	char before[64], name[40], color[32];
	GetEntPropString(owner, Prop_Data, "m_iName", before, sizeof(before));
	FormatEx(name, sizeof(name), "titan_supply_glow_%d", owner);
	g_cvGlowColor.GetString(color, sizeof(color));
	DispatchKeyValue(owner, "targetname", name);
	DispatchKeyValue(glow, "target", name);
	DispatchKeyValue(glow, "GlowColor", color);
	DispatchKeyValue(glow, "Mode", "0");
	DispatchKeyValueVector(glow, "origin", pos);
	DispatchSpawn(glow);
	DispatchKeyValue(owner, "targetname", before);
	Titan_SetParent(owner, glow);
	AcceptEntityInput(glow, "Enable");
	g_iOutline[glow] = EntIndexToEntRef(owner);
	if (Titan_EntSlot(owner))
	{
		g_iOwnOutline[owner] = EntIndexToEntRef(glow);
	}
	SDKHook(glow, SDKHook_SetTransmit, transmit);
	Outline_AskHook(glow);
}

/** Without the always-transmit flag the game asks the hook for each client. */
static void Outline_AskHook(int glow)
{
	int flags = GetEdictFlags(glow);
	if (flags & FL_EDICT_ALWAYS)
	{
		SetEdictFlags(glow, flags & ~FL_EDICT_ALWAYS);
	}
}

/** The game sets the flag again on some changes. */
public Action Timer_OutlineFlags(Handle timer)
{
	int end = Titan_EntityEnd();
	for (int glow = MaxClients + 1; glow < end; glow++)
	{
		if (g_iOutline[glow] != 0 && Titan_IsValidEnt(glow))
		{
			Outline_AskHook(glow);
		}
	}
	return Plugin_Continue;
}

/** The prop of a glow that this player may see at all, or -1. */
int Outline_OwnerFor(int glow, int client)
{
	Outline_AskHook(glow);
	if (!Titan_IsValidClient(client) || !IsPlayerAlive(client))
	{
		return -1;
	}
	return EntRefToEntIndex(g_iOutline[glow]);
}

/**
 * The player aims at prop `owner` from `distance`. The hooks ask this for every
 * living player on every tick, so a prop out of reach costs no trace.
 */
static bool Outline_AimedAt(int client, int owner, float distance)
{
	float eye[3], pos[3];
	GetClientEyePosition(client, eye);
	GetEntPropVector(owner, Prop_Data, "m_vecAbsOrigin", pos);
	return Outline_InReach(eye, pos, distance) && Util_GetAimTarget(client, distance) == owner;
}

/** Glow of loot: seen from a distance. */
public Action Hook_LootOutline(int glow, int client)
{
	int owner = Outline_OwnerFor(glow, client);
	if (owner <= 0)
	{
		return Plugin_Handled;
	}
	if (Radar_Sees(client))
	{
		return Plugin_Continue;
	}
	float distance = g_cvGlowDistance.FloatValue;
	if (distance > 0.0)
	{
		float eye[3], pos[3];
		GetClientAbsOrigin(client, eye);
		GetEntPropVector(owner, Prop_Data, "m_vecAbsOrigin", pos);
		if (GetVectorDistance(eye, pos, true) <= distance * distance)
		{
			return Plugin_Continue;
		}
	}
	return Outline_AimedAt(client, owner, LOOTING_DISTANCE_SUPPLY_DROP) ? Plugin_Continue : Plugin_Handled;
}

/** Glow of an oddity: seen only while the player aims at it from loot distance. */
public Action Hook_AimedOutline(int glow, int client)
{
	int owner = Outline_OwnerFor(glow, client);
	return owner > 0 && Outline_AimedAt(client, owner, LOOTING_DISTANCE) ? Plugin_Continue : Plugin_Handled;
}

/**
 * A prop with a glow is gone: remove the glow too. Removing or breaking a prop
 * only unparents its children, and one left alone stayed in the world for good
 * (#1042).
 */
void Outline_RemoveOf(int owner)
{
	int glow = EntRefToEntIndex(g_iOwnOutline[owner]);
	g_iOwnOutline[owner] = INVALID_ENT_REFERENCE;
	if (glow > 0)
	{
		g_iOutline[glow] = 0;
		AcceptEntityInput(glow, "Kill");
	}
}

/** Remove every glow whose prop is gone (round end, map end, unload). */
void Outline_RemoveOrphans()
{
	for (int glow = MaxClients + 1; glow < TITAN_ENTITY_SLOTS; glow++)
	{
		if (g_iOutline[glow] != 0 && EntRefToEntIndex(g_iOutline[glow]) <= 0)
		{
			g_iOutline[glow] = 0;
			if (IsValidEntity(glow))
			{
				AcceptEntityInput(glow, "Kill");
			}
		}
	}
}
