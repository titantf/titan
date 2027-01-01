// titan-mvm: the humans' buff intel of the Machine Attacks maps (#987).
//
// Machine Attacks maps spawn RED item_teamflags during a wave (bonus_self_buff_N,
// bonus_aura_buff_N, bonus_bomb_briefcaseN, bonus_buff_N) for a RED human to
// pick up. The flag's OnPickup outputs show the buff text, and its OnDrop
// outputs kill the flag, start the timer of the next bonus and, for the bomb
// briefcase, switch on the trigger that gives the buff. TF2's MvM never lets a
// defender pick up a flag (a live test found that even a plain RED flag stays
// where it is), so none of that ran.
//
// Here a living RED human touching a RED flag on an mvm_ma_ map carries it the
// map's way: the flag's OnPickup and OnPickupTeam1 outputs fire with the player
// as activator, and the flag rides on the player's back with the triggers the
// map parented to it. It is dropped at the player's feet, firing the flag's
// OnDrop outputs, after the map's own ForceDrop delay (read from the entity
// lump: a flag nobody really carries ignores ForceDrop), or when the carrier
// dies, leaves, changes team or uses dropitem, or the wave ends. One carrier
// per flag, one flag per player, and a dropped flag can't be taken again for
// 2 s. The robots' bomb (a BLU flag) is never touched.

#define MA_INTEL_ENTITIES 2048
#define MA_INTEL_COOLDOWN 2.0
#define MA_INTEL_INDEX_BITS 12
#define MA_INTEL_INDEX_MASK 0xFFF
#define MA_INTEL_SERIAL_MASK 0x7FFFF

bool g_bMaIntelMap;
// Flag targetname -> milliseconds after pickup of the ForceDrop in the flag's own OnPickup outputs.
StringMap g_hMaIntelForceDrop;
int g_iMaIntelCarrier[MA_INTEL_ENTITIES];  // userid of the player carrying the flag (0 none)
int g_iMaIntelPick[MA_INTEL_ENTITIES];     // serial of the current carry (0 none)
float g_fMaIntelNext[MA_INTEL_ENTITIES];   // game time the flag can be taken again
bool g_bMaIntelHooked[MA_INTEL_ENTITIES];  // a flag of a Machine Attacks map (ma-intel-near.sp checks these)
bool g_bMaIntelSeen[MA_INTEL_ENTITIES];    // logged as a RED flag the humans can take
int g_iMaIntelCarry[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
int g_iMaIntelSerial;

void MaIntel_Init()
{
	HookEvent("player_death", MaIntel_OnDeath);
	HookEvent("player_team", MaIntel_OnTeam);
	HookEvent("mvm_wave_complete", MaIntel_OnWaveEnd, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_failed", MaIntel_OnWaveEnd, EventHookMode_PostNoCopy);
	AddCommandListener(MaIntel_OnDropItem, "dropitem");
	// Late load: the map is already running.
	MaIntel_OnMapStart();
	int flag = -1;
	while ((flag = FindEntityByClassname(flag, "item_teamflag")) != -1)
	{
		MaIntel_Hook(flag);
	}
}

void MaIntel_OnMapStart()
{
	for (int client = 0; client <= MaxClients; client++)
	{
		g_iMaIntelCarry[client] = INVALID_ENT_REFERENCE;
	}
	g_bMaIntelMap = Mvm_MapContains("mvm_ma_");
	if (g_hMaIntelForceDrop == null)
	{
		g_hMaIntelForceDrop = new StringMap();
	}
	g_hMaIntelForceDrop.Clear();
	if (g_bMaIntelMap)
	{
		MaIntel_ReadLump();
	}
	MaIntelNear_OnMapStart();
}

/** The map's own ForceDrop delay of each RED flag, from its OnPickup outputs. */
void MaIntel_ReadLump()
{
	char key[64], value[1024], classname[64], name[64], team[8];
	char parts[5][256];
	int found = 0;
	int count = EntityLump.Length();
	for (int i = 0; i < count; i++)
	{
		EntityLumpEntry entry = EntityLump.Get(i);
		int keys = entry.Length;
		classname[0] = '\0';
		name[0] = '\0';
		team[0] = '\0';
		for (int k = 0; k < keys; k++)
		{
			entry.Get(k, key, sizeof(key), value, sizeof(value));
			if (StrEqual(key, "classname", false))
			{
				strcopy(classname, sizeof(classname), value);
			}
			else if (StrEqual(key, "targetname", false))
			{
				strcopy(name, sizeof(name), value);
			}
			else if (StrEqual(key, "TeamNum", false))
			{
				strcopy(team, sizeof(team), value);
			}
		}
		if (name[0] != '\0' && StrEqual(classname, "item_teamflag", false) && StringToInt(team) == view_as<int>(TFTeam_Red))
		{
			for (int k = 0; k < keys; k++)
			{
				entry.Get(k, key, sizeof(key), value, sizeof(value));
				if (!StrEqual(key, "OnPickup", false))
				{
					continue;
				}
				// Newer compiled maps separate the fields of an output with ESC instead of commas.
				ReplaceString(value, sizeof(value), "\x1B", ",");
				if (ExplodeString(value, ",", parts, sizeof(parts), sizeof(parts[])) < 4
					|| !StrEqual(parts[1], "ForceDrop", false)
					|| !(StrEqual(parts[0], name, false) || StrEqual(parts[0], "!self", false)))
				{
					continue;
				}
				int ms = RoundToNearest(StringToFloat(parts[3]) * 1000.0);
				int known;
				if (!g_hMaIntelForceDrop.GetValue(name, known) || ms < known)
				{
					g_hMaIntelForceDrop.SetValue(name, ms);
					found++;
				}
			}
		}
		delete entry;
	}
	LogMessage("Machine Attacks buff intel (#987): %d RED flags with a ForceDrop after pickup", found);
}

void MaIntel_OnCreated(int entity, const char[] classname)
{
	if (StrEqual(classname, "item_teamflag"))
	{
		SDKHook(entity, SDKHook_SpawnPost, MaIntel_SpawnPost);
	}
}

public void MaIntel_SpawnPost(int flag)
{
	SDKUnhook(flag, SDKHook_SpawnPost, MaIntel_SpawnPost);
	MaIntel_Hook(flag);
}

/**
 * Every flag of a Machine Attacks map. Its team can't be checked here: TF2 sets it in Activate, after
 * SpawnPost, so each flag still has no team now. MaIntel_TryPick leaves the robots' BLU bomb alone.
 */
void MaIntel_Hook(int flag)
{
	if (flag <= MaxClients || flag >= MA_INTEL_ENTITIES || !Mvm_MapContains("mvm_ma_"))
	{
		return;
	}
	g_iMaIntelCarrier[flag] = 0;
	g_iMaIntelPick[flag] = 0;
	g_fMaIntelNext[flag] = 0.0;
	g_bMaIntelHooked[flag] = true;
	g_bMaIntelSeen[flag] = false;
	SDKHook(flag, SDKHook_Touch, MaIntel_Touch);
}

void MaIntel_OnDestroyed(int entity)
{
	if (entity > MaxClients && entity < MA_INTEL_ENTITIES)
	{
		g_bMaIntelHooked[entity] = false;
	}
}

public Action MaIntel_Touch(int flag, int other)
{
	if (other >= 1 && other <= MaxClients)
	{
		char why[64];
		MaIntel_TryPick(flag, other, "touch", why, sizeof(why));
	}
	return Plugin_Continue;
}

/** Picks the flag up for the player when the rules allow it; why stays "" or says why not. */
void MaIntel_TryPick(int flag, int client, const char[] via, char[] why, int whyLen)
{
	if (!g_bMaIntelMap || !g_bMaIntelHooked[flag] || g_iMaIntelCarrier[flag] != 0 || GetGameTime() < g_fMaIntelNext[flag])
	{
		strcopy(why, whyLen, "flag busy or cooling down");
		return;
	}
	if (!IsClientInGame(client) || IsFakeClient(client) || !IsPlayerAlive(client) || GetClientTeam(client) != view_as<int>(TFTeam_Red))
	{
		strcopy(why, whyLen, "not a living RED human");
		return;
	}
	if (MaIntel_Carrying(client) != -1)
	{
		strcopy(why, whyLen, "already carries a flag");
		return;
	}
	if (!Mvm_Playing())
	{
		strcopy(why, whyLen, "not an MvM game");
		return;
	}
	// A map input may have changed the flag's team or disabled it; a real carry (should TF2 ever allow it) wins.
	if (GetEntProp(flag, Prop_Send, "m_iTeamNum") != view_as<int>(TFTeam_Red)
		|| (HasEntProp(flag, Prop_Send, "m_bDisabled") && GetEntProp(flag, Prop_Send, "m_bDisabled") != 0)
		|| (HasEntProp(flag, Prop_Send, "m_nFlagStatus") && GetEntProp(flag, Prop_Send, "m_nFlagStatus") != 0))
	{
		strcopy(why, whyLen, "flag disabled, not RED or not at home");
		return;
	}
	MaIntel_PickUp(flag, client, via);
}

/** The flag the player carries, or -1. */
int MaIntel_Carrying(int client)
{
	int flag = EntRefToEntIndex(g_iMaIntelCarry[client]);
	if (flag == -1)
	{
		g_iMaIntelCarry[client] = INVALID_ENT_REFERENCE;
	}
	return flag;
}

void MaIntel_PickUp(int flag, int client, const char[] via)
{
	g_iMaIntelSerial = (g_iMaIntelSerial % MA_INTEL_SERIAL_MASK) + 1;
	g_iMaIntelPick[flag] = g_iMaIntelSerial;
	g_iMaIntelCarrier[flag] = GetClientUserId(client);
	g_iMaIntelCarry[client] = EntIndexToEntRef(flag);
	// On the carrier's back like a carried intel; the map's triggers parented to the flag come along.
	SetVariantString("!activator");
	AcceptEntityInput(flag, "SetParent", client, client);
	SetVariantString("flag");
	AcceptEntityInput(flag, "SetParentAttachment", client, client);
	// Case matters here: TF2 spells this output "OnPickUp" and the team one "OnPickupTeam1".
	FireEntityOutput(flag, "OnPickUp", client);
	FireEntityOutput(flag, "OnPickupTeam1", client);
	int buffs = MaIntel_GiveBuffs(flag, client);
	char name[64];
	GetEntPropString(flag, Prop_Data, "m_iName", name, sizeof(name));
	int ms;
	if (!g_hMaIntelForceDrop.GetValue(name, ms))
	{
		ms = -1;
	}
	if (ms >= 0)
	{
		CreateTimer(float(ms) / 1000.0, MaIntel_TimerDrop, (g_iMaIntelSerial << MA_INTEL_INDEX_BITS) | flag, TIMER_FLAG_NO_MAPCHANGE);
	}
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	LogMessage("Machine Attacks buff intel (#987): %L picked up %s on %s by %s, %d buffs given (map ForceDrop after %d ms, -1 = carried until dropped)", client, name, map, via, buffs, ms);
}

public Action MaIntel_TimerDrop(Handle timer, int data)
{
	int flag = data & MA_INTEL_INDEX_MASK;
	if (g_iMaIntelPick[flag] != data >> MA_INTEL_INDEX_BITS)
	{
		return Plugin_Stop;
	}
	int client = GetClientOfUserId(g_iMaIntelCarrier[flag]);
	if (client > 0 && IsClientInGame(client))
	{
		MaIntel_Drop(client);
	}
	return Plugin_Stop;
}

/** Drops the carried flag at the player's feet and fires its OnDrop outputs. */
void MaIntel_Drop(int client)
{
	int flag = MaIntel_Carrying(client);
	g_iMaIntelCarry[client] = INVALID_ENT_REFERENCE;
	if (flag == -1)
	{
		return;
	}
	g_iMaIntelCarrier[flag] = 0;
	g_iMaIntelPick[flag] = 0;
	g_fMaIntelNext[flag] = GetGameTime() + MA_INTEL_COOLDOWN;
	AcceptEntityInput(flag, "ClearParent");
	float origin[3], angles[3];
	GetClientAbsOrigin(client, origin);
	TeleportEntity(flag, origin, angles, NULL_VECTOR);
	FireEntityOutput(flag, "OnDrop", client);
}

void MaIntel_OnDisconnect(int client)
{
	MaIntel_Drop(client);
}

public void MaIntel_OnDeath(Event event, const char[] name, bool dontBroadcast)
{
	if ((event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER) != 0)
	{
		return; // a feign: the Spy lives and keeps the intel (#6412)
	}
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && IsClientInGame(client))
	{
		MaIntel_Drop(client);
	}
}

public void MaIntel_OnTeam(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && IsClientInGame(client))
	{
		MaIntel_Drop(client);
	}
}

public void MaIntel_OnWaveEnd(Event event, const char[] name, bool dontBroadcast)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			MaIntel_Drop(client);
		}
	}
}

public Action MaIntel_OnDropItem(int client, const char[] command, int argc)
{
	if (client < 1 || client > MaxClients || !IsClientInGame(client) || MaIntel_Carrying(client) == -1)
	{
		return Plugin_Continue;
	}
	MaIntel_Drop(client);
	return Plugin_Handled;
}
