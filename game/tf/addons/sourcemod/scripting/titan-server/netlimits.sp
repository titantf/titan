// titan-server: values TF2 cannot send to players (#1580).
//
// Every network value has a fixed range. Outside it the engine sends the
// nearest value it can and writes a console line, again in every snapshot in
// which the entity changed: one fast pipe is about 100 lines, a giant robot 66
// a second. Our x10 and x1000 weapons, the plugins and the Machine Attacks
// robots made up to 900 000 lines a day, which pushed the useful log out.
//
// Players already get the capped value, so this module writes a value that fits
// first. Nothing in the game changes: not the flight of a projectile, the
// damage, the clip, the reload time or where a giant's eyes are.
// - m_vInitialVelocity of a projectile (3000 per axis) only tells the player's
//   game where a new projectile came from. All axes shrink together, so the
//   direction stays right (the engine caps each axis alone and bends it).
// - m_flPlaybackRate of the hands (-4 to 12) is the speed of the reload and
//   shoot animation, not of the reload itself.
// - the ammo shown to a Medic (500) stays 500 while the real count is higher.
// - m_angEyeAngles[0] (-90 to 90) is the copy of a player's pitch that others
//   see. Some robots look up with 359 instead of -1, which was sent as 90: they
//   seemed to look at the ground. Now it is sent as -1.
// - the eye height of a giant (256) is capped only while the snapshot is made
//   and put back before the next frame: shots and sight need the real height.

static float s_fNetEyeHeight[MAXPLAYERS + 1];  // the real eye height while 256 stands in for it, 0 = not swapped
static bool s_bNetEyeHooked[MAXPLAYERS + 1];
static bool s_bNetEyeSwapped;                  // somebody's is swapped

void NetLimits_Init()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			NetLimits_OnClientPutInServer(client);
		}
	}
}

void NetLimits_OnClientPutInServer(int client)
{
	s_fNetEyeHeight[client] = 0.0;
	s_bNetEyeHooked[client] = false;
	SDKHook(client, SDKHook_PostThinkPost, NetLimits_OnPostThinkPost);
}

void NetLimits_OnClientDisconnect(int client)
{
	s_fNetEyeHeight[client] = 0.0;
	s_bNetEyeHooked[client] = false;
}

void NetLimits_OnEntityCreated(int entity, const char[] classname)
{
	if (entity > MaxClients && strncmp(classname, "tf_projectile_", 14) == 0 && HasEntProp(entity, Prop_Send, "m_vInitialVelocity"))
	{
		// The game sets the velocity after this; the first transmit is before the first send.
		SDKHook(entity, SDKHook_SetTransmit, NetLimits_OnProjectileTransmit);
	}
}

public Action NetLimits_OnProjectileTransmit(int entity, int client)
{
	SDKUnhook(entity, SDKHook_SetTransmit, NetLimits_OnProjectileTransmit);
	float velocity[3];
	GetEntPropVector(entity, Prop_Send, "m_vInitialVelocity", velocity);
	if (NetLimits_FitVelocity(velocity))
	{
		SetEntPropVector(entity, Prop_Send, "m_vInitialVelocity", velocity);
	}
	return Plugin_Continue;
}

/** After the player's weapons ran this tick, before the snapshot. */
public void NetLimits_OnPostThinkPost(int client)
{
	NetLimits_FitHands(client);
	NetLimits_FitMedicAmmo(client);

	float pitch = GetEntPropFloat(client, Prop_Send, "m_angEyeAngles[0]");
	float fitted = NetLimits_FitPitch(pitch);
	if (fitted != pitch)
	{
		SetEntPropFloat(client, Prop_Send, "m_angEyeAngles[0]", fitted);
	}

	bool giant = GetEntPropFloat(client, Prop_Send, "m_vecViewOffset[2]") > NETLIMIT_EYE_HEIGHT;
	if (giant == s_bNetEyeHooked[client])
	{
		return;
	}
	s_bNetEyeHooked[client] = giant;
	if (giant)
	{
		SDKHook(client, SDKHook_SetTransmit, NetLimits_OnGiantTransmit);
	}
	else
	{
		SDKUnhook(client, SDKHook_SetTransmit, NetLimits_OnGiantTransmit);
	}
}

static void NetLimits_FitHands(int client)
{
	for (int i = 0; i < 2; i++)
	{
		int hands = GetEntPropEnt(client, Prop_Data, "m_hViewModel", i);
		if (hands == -1)
		{
			continue;
		}
		float rate = GetEntPropFloat(hands, Prop_Send, "m_flPlaybackRate");
		float fitted = NetLimits_FitRate(rate);
		if (fitted != rate)
		{
			SetEntPropFloat(hands, Prop_Send, "m_flPlaybackRate", fitted);
		}
	}
}

/**
 * CTFPlayer::TFPlayerThink sends the active weapon's clip (or the ammo of a
 * weapon without one) to the player's healers when it differs from the last
 * number, and warns above 500. It remembers the 500 it sent, not the number it
 * saw, so it warns 4 times a second for as long as the heal lasts. Remember the
 * real number for it, also before a heal starts: that think runs before this
 * one. m_nActiveWpnClipPrev has no netprop of its own: it is the
 * uint16 right behind m_nActiveWpnClip (tf_player.h).
 */
static void NetLimits_FitMedicAmmo(int client)
{
	if (!IsPlayerAlive(client) || TF2_IsPlayerInCondition(client, TFCond_Disguised))
	{
		return;
	}
	int weapon = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon");
	if (weapon == -1)
	{
		return;
	}
	// Prop_Data: the netprops are too narrow for counts like these.
	int ammo = GetEntProp(weapon, Prop_Data, "m_iClip1");
	if (ammo == -1)
	{
		int ammoType = GetEntProp(weapon, Prop_Data, "m_iPrimaryAmmoType");
		if (ammoType < 0 || ammoType >= GetEntPropArraySize(client, Prop_Data, "m_iAmmo"))
		{
			return;
		}
		ammo = GetEntProp(client, Prop_Data, "m_iAmmo", _, ammoType);
	}
	if (!NetLimits_HoldsAmmo(ammo))
	{
		return;
	}
	int offset = FindSendPropInfo("CTFPlayer", "m_nActiveWpnClip");
	if (offset <= 0)
	{
		return;
	}
	int sent = GetEntData(client, offset, 2) & 0xFFFF;
	int last = GetEntData(client, offset + 2, 2) & 0xFFFF;
	if (last != sent && !NetLimits_HoldsAmmo(last))
	{
		return;   // not the field we expect (a TF2 update moved it): leave it alone
	}
	if (sent != NETLIMIT_AMMO)
	{
		SetEntData(client, offset, NETLIMIT_AMMO, 2, true);
	}
	if (last != ammo)
	{
		SetEntData(client, offset + 2, ammo, 2);
	}
}

/** Called for each player who gets this giant in the snapshot; the first call swaps. */
public Action NetLimits_OnGiantTransmit(int client, int viewer)
{
	float height = GetEntPropFloat(client, Prop_Send, "m_vecViewOffset[2]");
	if (height > NETLIMIT_EYE_HEIGHT)
	{
		s_fNetEyeHeight[client] = height;
		s_bNetEyeSwapped = true;
		SetEntPropFloat(client, Prop_Send, "m_vecViewOffset[2]", NETLIMIT_EYE_HEIGHT);
	}
	return Plugin_Continue;
}

/** Start of the next frame, before any player or robot runs: the real eye heights come back. */
void NetLimits_RestoreEyes()
{
	if (!s_bNetEyeSwapped)
	{
		return;
	}
	s_bNetEyeSwapped = false;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (s_fNetEyeHeight[client] == 0.0)
		{
			continue;
		}
		// Anything else than 256: the game set a new height in between, keep that.
		if (IsClientInGame(client) && GetEntPropFloat(client, Prop_Send, "m_vecViewOffset[2]") == NETLIMIT_EYE_HEIGHT)
		{
			SetEntPropFloat(client, Prop_Send, "m_vecViewOffset[2]", s_fNetEyeHeight[client]);
		}
		s_fNetEyeHeight[client] = 0.0;
	}
}
