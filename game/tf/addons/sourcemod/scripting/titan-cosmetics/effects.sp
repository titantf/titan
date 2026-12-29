// titan-cosmetics: particle visibility and the "hide effects" toggle (legacy
// titan/effect.sp: Command_ToggleEffects, Hook_Effects). Respawn effects are
// hidden from viewers with `hideEffects`, from their owner in first person,
// and while the owner is dead or hidden (titan/hidden.inc). Settings are cached per client
// (no getter on the SetTransmit hot path). titan/spray.sp is not ported: its
// Steam-group gate was always open (titan/external/steamworks.sp:16), so the
// "Player Decal" hook never blocked anything.

bool g_bHideEffects[MAXPLAYERS + 1];
bool g_bThirdPerson[MAXPLAYERS + 1];

void Effects_Init()
{
	RegConsoleCmd("sm_eff", Command_ToggleEffects, "Hide or show particle effects");
	RegConsoleCmd("sm_effects", Command_ToggleEffects, "Hide or show particle effects");
}

void Effects_Reset(int client)
{
	g_bHideEffects[client] = false;
	g_bThirdPerson[client] = false;
}

void Effects_LoadSettings(int client)
{
	if (!g_bApi || !Cosmetics_IsHuman(client))
	{
		return;
	}
	int value = 0;
	g_bHideEffects[client] = TitanAPI_GetSetting(client, "hideEffects", value) && value != 0;
	value = 0;
	g_bThirdPerson[client] = TitanAPI_GetSetting(client, "thirdPerson", value) && value != 0;
}

/**
 * The account data came, from the saved copy or live. After the spawn (#4741): what the spawn had no data for goes on now.
 * Live data after the saved copy brings the settings again, no section update tells of them.
 */
void Cosmetics_OnLoaded(int client)
{
	bool thirdPerson = g_bThirdPerson[client];
	Skin_Reload(client);
	Effects_LoadSettings(client);
	SkinWeapons_Load(client);
	ThirdPerson_OnSettings(client, thirdPerson);
	Pyrovision_Apply(client);
	Radio_OnSettings(client);
	Choices_Update(client);
	Footprints_Update(client);
	Killstreak_Update(client);
	Resize_Sync(client, false);
	Glow_Sync(client, false);
	Frame_RespawnBack(GetClientUserId(client));
}

public Action Command_ToggleEffects(int client, int args)
{
	if (!Cosmetics_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (g_bApi && Titan_IsLowPerformance(client))
	{
		Cosmetics_Reply(client, Titan_IsContentOff(client) ? TITAN_CONTENTOFF_TEXT : TITAN_LOWPERF_TEXT);
		return Plugin_Handled;
	}
	g_bHideEffects[client] = !g_bHideEffects[client];
	if (g_bApi)
	{
		TitanAPI_SetSetting(client, "hideEffects", g_bHideEffects[client] ? 1 : 0);
	}
	// TF2 draws those for everybody at once: no plugin can keep them from one player (#4499).
	Cosmetics_Reply(client, g_bHideEffects[client]
		? "Now hiding effects. Unusual hats and weapons stay: TF2 draws those itself."
		: "No longer hiding effects.");
	return Plugin_Handled;
}

void Effects_SetFlags(int edict)
{
	int flags = GetEdictFlags(edict);
	if (flags & FL_EDICT_ALWAYS)
	{
		SetEdictFlags(edict, flags ^ FL_EDICT_ALWAYS);
	}
}

public Action Hook_EffectTransmit(int entity, int viewer)
{
	Effects_SetFlags(entity);
	if (viewer <= 0 || viewer > MaxClients || !IsClientInGame(viewer) || IsFakeClient(viewer))
	{
		return Plugin_Handled;
	}
	int owner = GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity");
	if (owner <= 0 || owner > MaxClients || !IsClientInGame(owner) || IsFakeClient(owner) || !IsPlayerAlive(owner)
		|| Titan_IsHidden(owner))
	{
		return Plugin_Handled;
	}
	if (owner == viewer && !g_bThirdPerson[viewer])
	{
		return Plugin_Handled;
	}
	return g_bHideEffects[viewer] ? Plugin_Handled : Plugin_Continue;
}
