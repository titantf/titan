// titan-plus: Titan+ lost trails (legacy titan/plus/trail/lost.sp, §16 rows
// 171–172). Six points: five particle systems parented to attachments (left
// / right foot, left / right hand, back) and a "special" unusual effect
// applied with the `attach particle effect` attribute (changes on respawn).
// Values are a particle name / effect index, "Random" (a new pick on every
// spawn) or "" (off). The menu writes one point (or "Apply To All": the five
// particle points) with `plus.set`, `Copy` emits `plus.lostTrails.copy` for
// a player in game (the server copies their stored trails). "Random (once)"
// in the menu picks one effect now and saves that effect, not "Random".
//
// The trails stay until death, team change, disconnect or while the player is
// hidden (titan/hidden.inc; back after); each particle point is one entity, checked against the limit.
//
// The particle list (lost_data.sp, generated from the game's item schema by
// `bun run game:unusuals`) holds every unusual hat and taunt effect, so a
// particle point first asks for the group, then lists that group.

static const char g_sLostAttachments[LOST_POINTS - 1][] = { "foot_L", "foot_R", "weapon_bone_L", "weapon_bone", "flag" };

int g_iLostEntity[MAXPLAYERS + 1][LOST_POINTS - 1];
int g_iLostMenuPoint[MAXPLAYERS + 1];   // 0..5 = point, 6 = Apply To All
int g_iLostMenuGroup[MAXPLAYERS + 1];   // LOST_GROUP_HATS / LOST_GROUP_TAUNTS
bool g_bLostMenuPicked[MAXPLAYERS + 1]; // a pick was made since the point was chosen

#define LOST_ALL 6
#define LOST_GROUP_HATS 0
#define LOST_GROUP_TAUNTS 1
#define LOST_TAUNT_FROM g_iLostTauntFrom[0] // first taunt effect in g_sLostParticles (lost_data.sp)

void Lost_Init()
{
	for (int client = 0; client <= MaxClients; client++)
	{
		for (int i = 0; i < LOST_POINTS - 1; i++)
		{
			g_iLostEntity[client][i] = INVALID_ENT_REFERENCE;
		}
	}
	RegConsoleCmd("sm_lt", Command_LostTrails, "Titan+ lost trails menu");
	RegConsoleCmd("sm_lost", Command_LostTrails, "Titan+ lost trails menu");
	RegConsoleCmd("sm_losttrail", Command_LostTrails, "Titan+ lost trails menu");
	RegConsoleCmd("sm_losttrails", Command_LostTrails, "Titan+ lost trails menu");
}

bool Lost_HasAny(int client)
{
	for (int i = 0; i < LOST_POINTS; i++)
	{
		if (g_sLost[client][i][0] != '\0')
		{
			return true;
		}
	}
	return false;
}

/** Legacy Lost_EffectName / Lost_SpecialEffectName. */
void Lost_EffectName(int point, const char[] value, char[] out, int maxlen)
{
	if (value[0] == '\0')
	{
		strcopy(out, maxlen, "Off");
		return;
	}
	if (StrEqual(value, "Random"))
	{
		strcopy(out, maxlen, "Random (each spawn)");
		return;
	}
	out[0] = '\0';
	if (point == LOST_POINTS - 1)
	{
		for (int i = 0; i < sizeof(g_sLostSpecial); i++)
		{
			if (StrEqual(value, g_sLostSpecial[i]))
			{
				strcopy(out, maxlen, g_sLostSpecialNames[i]);
				return;
			}
		}
	}
	else
	{
		for (int i = 0; i < sizeof(g_sLostParticles); i++)
		{
			if (StrEqual(value, g_sLostParticles[i]))
			{
				strcopy(out, maxlen, g_sLostNames[i]);
				return;
			}
		}
	}
}

/* ---------------------------------- spawn ---------------------------------- */

void Lost_OnSpawn(int client)
{
	// Legacy Event_LostTrails_PlayerSpawn: not for RED props in prop hunt.
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	bool propHunt = StrContains(map, "arena_") != -1 || StrContains(map, "ph_") != -1;
	if (!(propHunt && GetClientTeam(client) == view_as<int>(TFTeam_Red)))
	{
		Lost_Spawn(client);
	}
}

public Action Timer_LostTrail(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (Plus_IsHuman(client) && IsPlayerAlive(client))
	{
		Lost_Spawn(client);
	}
	return Plugin_Stop;
}

void Lost_Spawn(int client)
{
	if (!Plus_IsHuman(client) || !IsPlayerAlive(client) || !g_Plus[client].plus)
	{
		return;
	}
	Lost_Remove(client);
	if (Titan_IsHidden(client)) // they come back when the player shows again (#1446)
	{
		return;
	}
	float pos[3];
	GetEntPropVector(client, Prop_Send, "m_vecOrigin", pos);
	char particle[LOST_VALUE_MAX];
	for (int i = 0; i < LOST_POINTS - 1; i++)
	{
		// A custom player model (skin) may lack the attachment: SetParentAttachment would fail.
		if (g_sLost[client][i][0] == '\0' || LookupEntityAttachment(client, g_sLostAttachments[i]) == 0)
		{
			continue;
		}
		if (StrEqual(g_sLost[client][i], "Random"))
		{
			strcopy(particle, sizeof(particle), g_sLostParticles[GetRandomInt(0, sizeof(g_sLostParticles) - 1)]);
		}
		else
		{
			strcopy(particle, sizeof(particle), g_sLost[client][i]);
		}
		if (!Titan_CanSpawnEntity())
		{
			break;
		}
		int entity = CreateEntityByName("info_particle_system");
		if (entity <= MaxClients || !IsValidEntity(entity))
		{
			continue;
		}
		DispatchKeyValueVector(entity, "origin", pos);
		DispatchKeyValue(entity, "effect_name", particle);
		AcceptEntityInput(entity, "start");
		DispatchSpawn(entity);
		ActivateEntity(entity);
		SetVariantString("!activator");
		AcceptEntityInput(entity, "SetParent", client, entity, 0);
		SetVariantString(g_sLostAttachments[i]);
		AcceptEntityInput(entity, "SetParentAttachment", entity, entity, 0);
		SetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity", client);
		g_iLostEntity[client][i] = EntIndexToEntRef(entity);
		Effects_SetFlags(entity);
		SDKHook(entity, SDKHook_SetTransmit, Hook_EffectTransmit);
	}
	char special[LOST_VALUE_MAX];
	strcopy(special, sizeof(special), g_sLost[client][LOST_POINTS - 1]);
	if (special[0] != '\0' && g_bAttrib)
	{
		if (StrEqual(special, "Random"))
		{
			strcopy(special, sizeof(special), g_sLostSpecial[GetRandomInt(0, sizeof(g_sLostSpecial) - 1)]);
		}
		Address attrib = TF2Attrib_GetByName(client, "attach particle effect");
		if (attrib == Address_Null || TF2Attrib_GetValue(attrib) < 1.0)
		{
			TF2Attrib_SetByName(client, "attach particle effect", StringToFloat(special));
		}
	}
}

void Lost_Remove(int client)
{
	if (client <= 0 || client > MaxClients)
	{
		return;
	}
	for (int i = 0; i < LOST_POINTS - 1; i++)
	{
		int entity = EntRefToEntIndex(g_iLostEntity[client][i]);
		if (entity > MaxClients && IsValidEntity(entity))
		{
			SDKUnhook(entity, SDKHook_SetTransmit, Hook_EffectTransmit);
			RemoveEntity(entity);
		}
		g_iLostEntity[client][i] = INVALID_ENT_REFERENCE;
	}
	if (g_bAttrib && IsClientInGame(client) && g_sLost[client][LOST_POINTS - 1][0] != '\0')
	{
		TF2Attrib_RemoveByName(client, "attach particle effect");
	}
}
