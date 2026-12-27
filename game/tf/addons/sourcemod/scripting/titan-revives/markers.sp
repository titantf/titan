// Revive markers: making them, the g_Markers rows, health, and the heal beam
// from the first helper to the marker.

#define REVIVE_HEAL_SOUND "weapons/medigun_heal.wav"

/** A marker where the dead player stands, like TF2's MvM marker. */
void Markers_Create(int owner)
{
	float origin[3];
	GetClientAbsOrigin(owner, origin);
	origin[2] += 8.0;
	float lifetime = g_cvLifetime.FloatValue;
	Markers_CreateAt(owner, origin, 0, lifetime > 0.0 ? GetGameTime() + lifetime : 0.0);
}

/**
 * A marker of `owner` at `origin`: `maxHealth` 0 is half the owner's max
 * health, `expires` 0.0 never. Returns the marker, or -1.
 */
int Markers_CreateAt(int owner, const float origin[3], int maxHealth, float expires)
{
	if (!Titan_EntityRoom())
	{
		return -1;
	}
	int marker = CreateEntityByName("entity_revive_marker");
	if (marker == -1)
	{
		LogError("Could not create entity_revive_marker for client %d", owner);
		return -1;
	}
	int team = GetClientTeam(owner);
	int playerClass = view_as<int>(TF2_GetPlayerClass(owner));
	DispatchKeyValue(marker, "targetname", REVIVE_MARKER_NAME);
	SetEntPropEnt(marker, Prop_Send, "m_hOwner", owner);
	Markers_SetProp(marker, Prop_Send, "m_iTeamNum", team);
	Markers_SetProp(marker, Prop_Send, "m_nSolidType", 2);
	Markers_SetProp(marker, Prop_Send, "m_usSolidFlags", 8);
	Markers_SetProp(marker, Prop_Send, "m_CollisionGroup", 1);
	Markers_SetProp(marker, Prop_Send, "m_fEffects", 16);
	Markers_SetProp(marker, Prop_Send, "m_bSimulatedEveryTick", 1);
	Markers_SetProp(marker, Prop_Send, "m_nBody", playerClass > 0 ? playerClass - 1 : 0);
	Markers_SetProp(marker, Prop_Send, "m_nSequence", 1);
	Markers_SetProp(marker, Prop_Data, "m_iInitialTeamNum", team);
	if (HasEntProp(marker, Prop_Send, "m_flPlaybackRate"))
	{
		SetEntPropFloat(marker, Prop_Send, "m_flPlaybackRate", 1.0);
	}
	Native_BindOwner(owner, marker);
	if (!DispatchSpawn(marker) || !IsValidEntity(marker))
	{
		if (IsValidEntity(marker))
		{
			AcceptEntityInput(marker, "Kill");
		}
		return -1;
	}
	TeleportEntity(marker, origin, NULL_VECTOR, NULL_VECTOR);
	Markers_SetMaxHealth(marker, maxHealth > 0 ? maxHealth : Markers_DefaultMaxHealth(owner));
	Markers_SetHealth(marker, 1);
	Markers_Register(marker, owner, expires);
	return marker;
}

/** SetEntProp when the marker has the property (a TF2 update may drop one). */
static void Markers_SetProp(int marker, PropType type, const char[] prop, int value)
{
	if (HasEntProp(marker, type, prop))
	{
		SetEntProp(marker, type, prop, value);
	}
}

/** Adds a row for `marker` (or updates it): `owner` -1 = read m_hOwner, `expires` 0.0 = keep. */
void Markers_Register(int marker, int owner, float expires)
{
	if (g_Markers == null || !IsValidEntity(marker))
	{
		return;
	}
	Native_Ensure();
	int record = Markers_Find(marker);
	if (record == -1)
	{
		record = g_Markers.Push(EntIndexToEntRef(marker));
		g_Markers.Set(record, -1, Rec_Owner);
		g_Markers.Set(record, 0.0, Rec_Progress);
		g_Markers.Set(record, -1, Rec_Beam);
		g_Markers.Set(record, 0, Rec_BeamHelper);
		g_Markers.Set(record, 0.0, Rec_Expires);
	}
	int propOwner = Markers_Owner(marker);
	if (propOwner > 0)
	{
		owner = propOwner;
	}
	if (owner > 0)
	{
		g_Markers.Set(record, owner, Rec_Owner);
		g_bPrompted[owner] = false;
	}
	if (expires > 0.0)
	{
		g_Markers.Set(record, expires, Rec_Expires);
	}
}

int Markers_Find(int marker)
{
	for (int record = 0; record < g_Markers.Length; record++)
	{
		if (EntRefToEntIndex(g_Markers.Get(record, Rec_Marker)) == marker)
		{
			return record;
		}
	}
	return -1;
}

int Markers_FindForOwner(int owner)
{
	for (int record = 0; record < g_Markers.Length; record++)
	{
		int marker = EntRefToEntIndex(g_Markers.Get(record, Rec_Marker));
		if (marker != INVALID_ENT_REFERENCE && Markers_Owner(marker, g_Markers.Get(record, Rec_Owner)) == owner)
		{
			return marker;
		}
	}
	return -1;
}

/** The dead player of a marker (m_hOwner), else `fallback`. */
int Markers_Owner(int marker, int fallback = -1)
{
	int owner = GetEntPropEnt(marker, Prop_Send, "m_hOwner");
	return owner > 0 ? owner : fallback;
}

/** A marker this plugin made (TF2's own MvM markers have no targetname). */
bool Markers_IsOwn(int marker)
{
	char name[32];
	GetEntPropString(marker, Prop_Data, "m_iName", name, sizeof(name));
	return StrEqual(name, REVIVE_MARKER_NAME);
}

/** Drops a row and its beam, so no beam outlives its marker. */
void Markers_Erase(int record)
{
	Beam_Stop(record);
	g_Markers.Erase(record);
}

/** The marker is gone (OnEntityDestroyed). */
void Markers_Forget(int marker)
{
	int record = Markers_Find(marker);
	if (record != -1)
	{
		Markers_Erase(record);
	}
}

/** Same by reference, after TF2 may already have removed the marker and its row. */
void Markers_ForgetRef(int markerRef)
{
	int record = g_Markers.FindValue(markerRef, Rec_Marker);
	if (record != -1)
	{
		Markers_Erase(record);
	}
}

/** Removes the row at `record` and, when this plugin made it, the marker. */
void Markers_Remove(int record)
{
	int marker = EntRefToEntIndex(g_Markers.Get(record, Rec_Marker));
	Markers_Erase(record);
	if (marker != INVALID_ENT_REFERENCE && Markers_IsOwn(marker))
	{
		AcceptEntityInput(marker, "Kill");
	}
}

/** This plugin's marker of `owner` (respawned, left). */
void Markers_RemoveOwned(int owner)
{
	if (g_Markers == null)
	{
		return;
	}
	for (int record = g_Markers.Length - 1; record >= 0; record--)
	{
		if (record < g_Markers.Length && g_Markers.Get(record, Rec_Owner) == owner)
		{
			Markers_Remove(record);
		}
	}
}

/** Every marker this plugin made (round start, revives turned off, unload). */
void Markers_RemoveAllOwn()
{
	if (g_Markers == null)
	{
		return;
	}
	for (int record = g_Markers.Length - 1; record >= 0; record--)
	{
		if (record < g_Markers.Length)
		{
			Markers_Remove(record);
		}
	}
}

/** Half the player's max health, like TF2's MvM marker. */
int Markers_DefaultMaxHealth(int owner)
{
	int maxHealth = GetEntProp(owner, Prop_Data, "m_iMaxHealth") / 2;
	return maxHealth > 0 ? maxHealth : 1;
}

int Markers_GetHealth(int marker)
{
	return GetEntProp(marker, Prop_Data, "m_iHealth");
}

void Markers_SetHealth(int marker, int health)
{
	SetEntProp(marker, Prop_Data, "m_iHealth", health);
}

int Markers_GetMaxHealth(int marker)
{
	return GetEntProp(marker, Prop_Data, "m_iMaxHealth");
}

void Markers_SetMaxHealth(int marker, int maxHealth)
{
	if (maxHealth > 0)
	{
		SetEntProp(marker, Prop_Data, "m_iMaxHealth", maxHealth);
	}
}

/** The heal beam from `helper` to the marker: one per marker, moved when the first helper changes. */
void Beam_Update(int record, int marker, int helper)
{
	int beam = EntRefToEntIndex(g_Markers.Get(record, Rec_Beam));
	if (beam != INVALID_ENT_REFERENCE && g_Markers.Get(record, Rec_BeamHelper) == helper)
	{
		return;
	}
	Beam_Stop(record);
	if (!Titan_EntityRoom())
	{
		return;
	}
	beam = CreateEntityByName("info_particle_system");
	if (beam == -1)
	{
		return;
	}
	char effect[40];
	strcopy(effect, sizeof(effect), "medicgun_beam_blue_targeted");
	if (GetClientTeam(helper) == view_as<int>(TFTeam_Red))
	{
		strcopy(effect, sizeof(effect), "medicgun_beam_red_targeted");
	}
	DispatchKeyValue(beam, "effect_name", effect);
	if (!DispatchSpawn(beam) || !IsValidEntity(beam))
	{
		if (IsValidEntity(beam))
		{
			AcceptEntityInput(beam, "Kill");
		}
		return;
	}
	float origin[3];
	GetClientAbsOrigin(helper, origin);
	TeleportEntity(beam, origin, NULL_VECTOR, NULL_VECTOR);
	SetVariantString("!activator");
	AcceptEntityInput(beam, "SetParent", helper);
	if (HasEntProp(beam, Prop_Send, "m_hControlPointEnts"))
	{
		SetEntPropEnt(beam, Prop_Send, "m_hControlPointEnts", marker, 0);
	}
	if (HasEntProp(beam, Prop_Send, "m_iControlPointParents"))
	{
		SetEntProp(beam, Prop_Send, "m_iControlPointParents", marker, 4, 0);
	}
	ActivateEntity(beam);
	AcceptEntityInput(beam, "Start");
	EmitSoundToAll(REVIVE_HEAL_SOUND, helper, SNDCHAN_STATIC);
#if defined TITAN_BOTS_REVIVE
	LogMessage("REVTEST heal sound on %d", GetClientUserId(helper));
#endif
	g_Markers.Set(record, EntIndexToEntRef(beam), Rec_Beam);
	g_Markers.Set(record, helper, Rec_BeamHelper);
}

/** This player leaves the server. Their heal sound loops, and only a player who is still here can be made silent. */
void Beam_StopFrom(int helper)
{
	for (int record = 0; g_Markers != null && record < g_Markers.Length; record++)
	{
		if (g_Markers.Get(record, Rec_BeamHelper) == helper)
		{
			Beam_Stop(record);
		}
	}
}

void Beam_Stop(int record)
{
	int beam = EntRefToEntIndex(g_Markers.Get(record, Rec_Beam));
	if (beam != INVALID_ENT_REFERENCE)
	{
		AcceptEntityInput(beam, "Stop");
		if (HasEntProp(beam, Prop_Send, "m_hControlPointEnts"))
		{
			SetEntPropEnt(beam, Prop_Send, "m_hControlPointEnts", -1, 0);
		}
		AcceptEntityInput(beam, "Kill");
	}
	int helper = g_Markers.Get(record, Rec_BeamHelper);
	if (helper > 0 && helper <= MaxClients && IsClientInGame(helper))
	{
		StopSound(helper, SNDCHAN_STATIC, REVIVE_HEAL_SOUND);
#if defined TITAN_BOTS_REVIVE
		LogMessage("REVTEST heal sound off %d", GetClientUserId(helper));
#endif
	}
	g_Markers.Set(record, -1, Rec_Beam);
	g_Markers.Set(record, 0, Rec_BeamHelper);
}
