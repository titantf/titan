// titan-cosmetics: the unusual effect of a taunt from the player's slots on titan.tf
// (titantf/titan#1726, taunt_slots.sp). It is made here and lasts as long as the
// taunt: TF2 only shows the effect of a taunt in the player's own backpack. An Unusual custom
// taunt (custom_taunts.sp, #1727) has the same effect. Hidden for those
// who switched effects off, and gone while the player is hidden (a Spy's cloak).

static int s_iTauntEffect[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };

void TauntLoadout_OnMapStart()
{
	for (int client = 0; client <= MAXPLAYERS; client++)
	{
		s_iTauntEffect[client] = INVALID_ENT_REFERENCE;
	}
}

/** Plays the particle system `effect` around the player until the taunt ends; "" is none. */
void TauntLoadout_Effect(int client, const char[] effect)
{
	TauntLoadout_Remove(client);
	if (effect[0] == '\0' || Titan_IsHidden(client) || !Titan_CanSpawnEntity())
	{
		return;
	}
	int entity = CreateEntityByName("info_particle_system");
	if (entity <= MaxClients || !IsValidEntity(entity))
	{
		return;
	}
	float pos[3];
	GetEntPropVector(client, Prop_Send, "m_vecOrigin", pos);
	DispatchKeyValueVector(entity, "origin", pos);
	DispatchKeyValue(entity, "effect_name", effect);
	AcceptEntityInput(entity, "start");
	DispatchSpawn(entity);
	ActivateEntity(entity);
	SetVariantString("!activator");
	AcceptEntityInput(entity, "SetParent", client, entity, 0);
	SetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity", client);
	Effects_SetFlags(entity);
	SDKHook(entity, SDKHook_SetTransmit, TauntLoadout_Transmit);
	s_iTauntEffect[client] = EntIndexToEntRef(entity);
}

/** As Hook_EffectTransmit, but the player sees their own: a taunt is in third person. */
public Action TauntLoadout_Transmit(int entity, int viewer)
{
	Effects_SetFlags(entity);
	if (viewer <= 0 || viewer > MaxClients || !IsClientInGame(viewer) || IsFakeClient(viewer))
	{
		return Plugin_Handled;
	}
	int owner = GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity");
	if (owner <= 0 || owner > MaxClients || !IsClientInGame(owner) || !IsPlayerAlive(owner) || Titan_IsHidden(owner))
	{
		return Plugin_Handled;
	}
	return g_bHideEffects[viewer] || TauntStand_For(owner, viewer) ? Plugin_Handled : Plugin_Continue;
}

/** The taunt ended, or the player died, hid or left. */
void TauntLoadout_Remove(int client)
{
	int entity = EntRefToEntIndex(s_iTauntEffect[client]);
	if (entity > MaxClients && IsValidEntity(entity))
	{
		Titan_EndEffect(entity);
	}
	s_iTauntEffect[client] = INVALID_ENT_REFERENCE;
}
