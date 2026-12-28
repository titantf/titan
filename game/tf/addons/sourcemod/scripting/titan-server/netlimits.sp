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
// - the ammo shown to a Medic (500) is set to 500 here while the real count is
//   higher, so TF2 never has a number to cap. A disguised Spy's fake count too.
// - m_angEyeAngles[0] (-90 to 90) is the copy of a player's pitch that others
//   see. Some robots look up with 359 instead of -1, which was sent as 90: they
//   seemed to look at the ground. Now it is sent as -1.
// - the eye height of a giant (256) is capped only while the snapshot is made
//   and put back before the next frame: shots and sight need the real height.

static float s_fNetEyeHeight[MAXPLAYERS + 1];  // the real eye height while 256 stands in for it, 0 = not swapped
static bool s_bNetEyeHooked[MAXPLAYERS + 1];
static bool s_bNetEyeSwapped;                  // somebody's is swapped
static bool s_bMedicAmmoHeld[MAXPLAYERS + 1];  // Medics see 500 instead of a higher count
static int s_iMedicAmmoWeapon[MAXPLAYERS + 1]; // the weapon of s_bMedicAmmoClip (reference)
static bool s_bMedicAmmoClip[MAXPLAYERS + 1];  // TF2 shows its clip, not its ammo pool
static int s_iMedicAmmoFake[MAXPLAYERS + 1];   // the disguise weapon whose fake count was checked (reference)

// Where TF2 keeps the fields below, the same for every player, weapon and pair of hands. They are read for
// each player in each tick, and a look up by name costs more than all the rest (#3971).
static int s_iNetHands;       // player: m_hViewModel, two handles
static int s_iNetRate;        // hands: m_flPlaybackRate
static int s_iNetPitch;       // player: m_angEyeAngles[0]
static int s_iNetEyes;        // player: m_vecViewOffset[2]
static int s_iNetWeapon;      // player: m_hActiveWeapon
static int s_iNetCond;        // player: m_nPlayerCond, the first 32 conditions
static int s_iNetCondBits;    // player: _condition_bits, the same 32 again: TF2 uses both
static int s_iNetAmmo;        // player: m_iAmmo, one number for each kind of ammo
static int s_iNetAmmoKinds;
static int s_iNetSent;        // player: m_nActiveWpnClip
static int s_iNetTick;        // player: m_nTickBase
static int s_iNetClip;        // weapon: m_iClip1
static int s_iNetAmmoKind;    // weapon: m_iPrimaryAmmoType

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

/** Looks the fields up with the first player. False: TF2 changed, and nothing here may touch a player. */
static bool NetLimits_Ready(int client)
{
	static bool looked, found;
	if (looked)
	{
		return found;
	}
	looked = true;
	s_iNetHands = FindDataMapInfo(client, "m_hViewModel");
	s_iNetAmmo = FindDataMapInfo(client, "m_iAmmo");
	s_iNetRate = FindSendPropInfo("CTFViewModel", "m_flPlaybackRate");
	s_iNetPitch = FindSendPropInfo("CTFPlayer", "m_angEyeAngles[0]");
	s_iNetEyes = FindSendPropInfo("CTFPlayer", "m_vecViewOffset[2]");
	s_iNetWeapon = FindSendPropInfo("CTFPlayer", "m_hActiveWeapon");
	s_iNetCond = FindSendPropInfo("CTFPlayer", "m_nPlayerCond");
	s_iNetCondBits = FindSendPropInfo("CTFPlayer", "_condition_bits");
	s_iNetSent = FindSendPropInfo("CTFPlayer", "m_nActiveWpnClip");
	s_iNetTick = FindSendPropInfo("CTFPlayer", "m_nTickBase");   // only a netprop, not in the data map
	found = s_iNetHands > 0 && s_iNetAmmo > 0 && s_iNetRate > 0 && s_iNetPitch > 0 && s_iNetEyes > 0 && s_iNetWeapon > 0
		&& s_iNetCond > 0 && s_iNetCondBits > 0 && s_iNetSent > 0 && s_iNetTick > 0;
	if (found)
	{
		s_iNetAmmoKinds = GetEntPropArraySize(client, Prop_Data, "m_iAmmo");
	}
	else
	{
		LogError("Net limits are off, TF2 has no such field: hands %d, ammo %d, rate %d, pitch %d, eyes %d, weapon %d, conditions %d %d, sent %d, tick %d",
			s_iNetHands, s_iNetAmmo, s_iNetRate, s_iNetPitch, s_iNetEyes, s_iNetWeapon, s_iNetCond, s_iNetCondBits, s_iNetSent, s_iNetTick);
	}
	return found;
}

void NetLimits_OnClientPutInServer(int client)
{
	s_fNetEyeHeight[client] = 0.0;
	s_bNetEyeHooked[client] = false;
	SDKHook(client, SDKHook_PostThinkPost, NetLimits_OnPostThinkPost);
	s_bMedicAmmoHeld[client] = false;
	s_iMedicAmmoWeapon[client] = 0;
	s_iMedicAmmoFake[client] = 0;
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
	if (!NetLimits_Ready(client))
	{
		return;
	}
	NetLimits_FitHands(client);

	float pitch = GetEntDataFloat(client, s_iNetPitch);
	float fitted = NetLimits_FitPitch(pitch);
	if (fitted != pitch)
	{
		SetEntPropFloat(client, Prop_Send, "m_angEyeAngles[0]", fitted);
	}

	bool giant = GetEntDataFloat(client, s_iNetEyes) > NETLIMIT_EYE_HEIGHT;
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
		int hands = GetEntDataEnt2(client, s_iNetHands + i * 4);
		if (hands == -1)
		{
			continue;
		}
		float rate = GetEntDataFloat(hands, s_iNetRate);
		float fitted = NetLimits_FitRate(rate);
		if (fitted != rate)
		{
			SetEntPropFloat(hands, Prop_Send, "m_flPlaybackRate", fitted);
		}
	}
}

/**
 * CTFPlayer::TFPlayerThink sends the active weapon's ammo to the player's
 * healers, at most every 0.25 s, when it differs from the last number it sent.
 * Above 500 it warns, sends 500 and remembers that 500, so it warned again each
 * 0.25 s, and once for every weapon switch of an Engineer with 600 metal. So set
 * that 500 here and move its next send away while the ammo stays above 500: the
 * Medic sees 500, as before.
 *
 * Neither field has a netprop of its own: m_nActiveWpnClipPrev (uint16) and
 * m_flNextClipSendTime (float) come right after m_nActiveWpnClip (tf_player.h).
 * This runs before the player's command, so before that think. `select` is the
 * weapon the command switches to (0 = none): the switch comes before the think.
 */
void NetLimits_OnPlayerRunCmd(int client, int select)
{
	if (!NetLimits_Ready(client) || !IsPlayerAlive(client))
	{
		s_bMedicAmmoHeld[client] = false;
		return;
	}
	bool high;
	int conditions = GetEntData(client, s_iNetCond) | GetEntData(client, s_iNetCondBits);
	if (conditions & (1 << view_as<int>(TFCond_Disguised)))
	{
		NetLimits_FitDisguise(client);
	}
	else
	{
		high = NetLimits_MedicAmmoHigh(client, select);
	}
	if (!high && !s_bMedicAmmoHeld[client])
	{
		return;
	}
	s_bMedicAmmoHeld[client] = high;
	// The clock of the player's command, which the think uses.
	float now = GetEntData(client, s_iNetTick) * GetTickInterval();
	if (!high)
	{
		SetEntDataFloat(client, s_iNetSent + 4, now);   // the Medic gets the new number at once
		return;
	}
	if ((GetEntData(client, s_iNetSent, 2) & 0xFFFF) != NETLIMIT_AMMO)
	{
		SetEntData(client, s_iNetSent, NETLIMIT_AMMO, 2, true);
	}
	SetEntData(client, s_iNetSent + 2, NETLIMIT_AMMO, 2);
	SetEntDataFloat(client, s_iNetSent + 4, now + NETLIMIT_AMMO_HOLD);
}

/** Is the number TF2 reads for the weapon in the hands more than a Medic can be shown? */
static bool NetLimits_MedicAmmoHigh(int client, int select)
{
	int weapon = select > MaxClients && IsValidEntity(select) && HasEntProp(select, Prop_Data, "m_iClip1")
		? select : GetEntDataEnt2(client, s_iNetWeapon);
	if (weapon == -1)
	{
		return false;
	}
	int clip, pool;
	NetLimits_ReadAmmo(client, weapon, clip, pool);
	if (clip <= NETLIMIT_AMMO && pool <= NETLIMIT_AMMO)
	{
		return false;
	}
	int ref = EntIndexToEntRef(weapon);
	if (ref != s_iMedicAmmoWeapon[client])
	{
		s_iMedicAmmoWeapon[client] = ref;
		s_bMedicAmmoClip[client] = NetLimits_UsesClip(weapon, clip);
	}
	return NetLimits_AmmoTooHigh(s_bMedicAmmoClip[client], clip, pool);
}

/**
 * Does TF2 show the clip of this weapon, or its ammo pool? A minigun can have a
 * clip number too, so ask the game's own script function. The answer comes back
 * in the weapon's health, which weapons do not use.
 */
static bool NetLimits_UsesClip(int weapon, int clip)
{
	int health = GetEntProp(weapon, Prop_Data, "m_iHealth");
	SetEntProp(weapon, Prop_Data, "m_iHealth", 0);
	SetVariantString("self.SetHealth(self.UsesClipsForAmmo1() ? 1 : 2)");
	AcceptEntityInput(weapon, "RunScriptCode");   // runs now, in this frame
	int answer = GetEntProp(weapon, Prop_Data, "m_iHealth");
	SetEntProp(weapon, Prop_Data, "m_iHealth", health);
	return answer == 1 || (answer != 2 && clip >= 0);
}

/**
 * Of a disguised Spy, TF2 sends the ammo of the player it copies: 600 for an
 * Engineer's metal. It picks that number once for each disguise weapon.
 */
static void NetLimits_FitDisguise(int client)
{
	int weapon = GetEntPropEnt(client, Prop_Send, "m_hDisguiseWeapon");
	if (weapon == -1)
	{
		return;
	}
	int ref = EntIndexToEntRef(weapon);
	if (ref == s_iMedicAmmoFake[client])
	{
		return;
	}
	s_iMedicAmmoFake[client] = ref;
	char code[96];
	FormatEx(code, sizeof(code), "if (self.GetDisguiseAmmoCount() > %d) self.SetDisguiseAmmoCount(%d)", NETLIMIT_AMMO, NETLIMIT_AMMO);
	SetVariantString(code);
	AcceptEntityInput(client, "RunScriptCode");   // runs now, in this frame
}

static void NetLimits_ReadAmmo(int client, int weapon, int &clip, int &pool)
{
	// The data map, not the netprops: those are too narrow for counts like these.
	if (s_iNetClip <= 0 || s_iNetAmmoKind <= 0)
	{
		s_iNetClip = FindDataMapInfo(weapon, "m_iClip1");
		s_iNetAmmoKind = FindDataMapInfo(weapon, "m_iPrimaryAmmoType");
		if (s_iNetClip <= 0 || s_iNetAmmoKind <= 0)
		{
			clip = pool = 0;
			return;
		}
	}
	clip = GetEntData(weapon, s_iNetClip);
	int kind = GetEntData(weapon, s_iNetAmmoKind);
	pool = kind >= 0 && kind < s_iNetAmmoKinds ? GetEntData(client, s_iNetAmmo + kind * 4) : 0;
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
