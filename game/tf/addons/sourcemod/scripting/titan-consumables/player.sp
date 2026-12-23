// titan-consumables: effects on the consuming player (legacy consumable/
// {saxxy,glowingdust,inflatable,designer,spacewarp}.sp, titan/stock/
// {light,zoom}.sp and the spawn/frame glue of titan/event.sp). The Deflator
// (deflator.sp) writes its tiny heads through Player_OnGameFrame.

#define LIGHT_BRIGHTNESS 5
#define LIGHT_DISTANCE 160.0
#define SOUND_CHARGE "misc/doomsday_missile_launch.wav"
#define SOUND_DISAPPEAR "misc/halloween/spell_spawn_boss_disappear.wav"
#define SOUND_APPEAR "misc/halloween/spell_spawn_boss.wav"
#define PRTCL_DISAPPEAR "eb_tp_escape_bits"
#define PRTCL_APPEAR "eb_tp_normal_bits"
#define PRTCL_CHARGE "charge_up"
#define DEFLATOR_HEAD_SCALE 0.5 // the Deflator's tiny heads (deflator.sp)

static const char s_LightColors[][] = { "255 0 0", "255 255 0", "0 255 0", "0 255 255", "0 0 255", "255 0 255" };

bool g_bSaxxy[MAXPLAYERS + 1];
bool g_bGlowingDust[MAXPLAYERS + 1];
int g_iLight[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
float g_flHeadScale[MAXPLAYERS + 1];
float g_flHandsScale[MAXPLAYERS + 1];
float g_flTorsoScale[MAXPLAYERS + 1];
bool g_bDeflating;     // a Deflator runs (deflator.sp): every living head is DEFLATOR_HEAD_SCALE
bool g_bTeleporting[MAXPLAYERS + 1];
int g_iFOV[MAXPLAYERS + 1];
int g_iDefaultFOV[MAXPLAYERS + 1];
bool g_bDesignerWaiting[MAXPLAYERS + 1];
Handle g_hDesignerHud;

void Player_Init()
{
	RegConsoleCmd("sm_light", Command_RemoveLight, "Remove your glowing dust");
	g_hDesignerHud = CreateHudSynchronizer();
	for (int client = 1; client <= MaxClients; client++)
	{
		g_flHeadScale[client] = 1.0;
		g_flHandsScale[client] = 1.0;
		g_flTorsoScale[client] = 1.0;
	}
}

void Player_Precache()
{
	PrecacheSound(SOUND_CHARGE, true);
	PrecacheSound(SOUND_DISAPPEAR, true);
	PrecacheSound(SOUND_APPEAR, true);
}

void Player_ResetClient(int client)
{
	Player_RemoveLight(client);
	g_bSaxxy[client] = false;
	g_flHeadScale[client] = 1.0;
	g_flHandsScale[client] = 1.0;
	g_flTorsoScale[client] = 1.0;
	g_bTeleporting[client] = false;
	g_iFOV[client] = 0;
	g_iDefaultFOV[client] = 0;
	if (g_bDesignerWaiting[client] && g_bChat)
	{
		TitanChat_CancelCapture(client);
	}
	g_bDesignerWaiting[client] = false;
}

/* --------------------------------- saxxy ---------------------------------- */

bool Player_Saxxy(int client)
{
	if (!g_bAttrib)
	{
		return false;
	}
	g_bSaxxy[client] = true;
	if (IsPlayerAlive(client))
	{
		TF2Attrib_SetByName(client, "turn to gold", 1.0);
	}
	return true;
}

/* ------------------------------ glowing dust ------------------------------ */

static void Player_GiveLight(int client)
{
	if (!Cons_CanSpawnEntity(client))
	{
		return;
	}
	int light = CreateEntityByName("light_dynamic");
	if (light == -1)
	{
		return;
	}
	DispatchKeyValue(light, "_light", s_LightColors[GetRandomInt(0, sizeof(s_LightColors) - 1)]);
	SetEntProp(light, Prop_Send, "m_Exponent", LIGHT_BRIGHTNESS);
	SetEntPropFloat(light, Prop_Send, "m_Radius", LIGHT_DISTANCE);
	DispatchSpawn(light);
	float pos[3];
	GetClientEyePosition(client, pos);
	TeleportEntity(light, pos, NULL_VECTOR, NULL_VECTOR);
	SetVariantString("!activator");
	AcceptEntityInput(light, "SetParent", client);
	g_iLight[client] = EntIndexToEntRef(light);
	if (Titan_IsHidden(client))
	{
		AcceptEntityInput(light, "TurnOff");
	}
}

/** The dust is dark while its player is hidden (#1446): it would light up a cloaked Spy. */
void Player_OnConditionAdded(int client, TFCond condition)
{
	int light = EntRefToEntIndex(g_iLight[client]);
	if (light > MaxClients && Titan_HidesCondition(condition))
	{
		AcceptEntityInput(light, "TurnOff");
	}
}

void Player_OnConditionRemoved(int client, TFCond condition)
{
	if (g_iLight[client] != INVALID_ENT_REFERENCE && Titan_HidesCondition(condition))
	{
		RequestFrame(Frame_LightBack, GetClientUserId(client));
	}
}

/** A frame later, when every condition that ended together is gone: the light is back unless another still hides them. */
public void Frame_LightBack(int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || !IsClientInGame(client) || Titan_IsHidden(client))
	{
		return;
	}
	int light = EntRefToEntIndex(g_iLight[client]);
	if (light > MaxClients)
	{
		AcceptEntityInput(light, "TurnOn");
	}
}

void Player_RemoveLight(int client)
{
	int light = EntRefToEntIndex(g_iLight[client]);
	if (light != INVALID_ENT_REFERENCE && light > MaxClients)
	{
		RemoveEntity(light);
	}
	g_iLight[client] = INVALID_ENT_REFERENCE;
	g_bGlowingDust[client] = false;
}

bool Player_GlowingDust(int client)
{
	g_bGlowingDust[client] = true;
	if (IsPlayerAlive(client))
	{
		int light = EntRefToEntIndex(g_iLight[client]);
		if (light != INVALID_ENT_REFERENCE && light > MaxClients)
		{
			RemoveEntity(light);
		}
		g_iLight[client] = INVALID_ENT_REFERENCE;
		Player_GiveLight(client);
	}
	return true;
}

public Action Command_RemoveLight(int client, int args)
{
	if (!Cons_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (g_bGlowingDust[client])
	{
		Player_RemoveLight(client);
		Titan_PrintToChat(client, "Your glowing dust wore off.");
	}
	else
	{
		Titan_PrintToChat(client, "There wasn't any glowing dust on you.");
	}
	return Plugin_Handled;
}

void Player_OnEntityDestroyed(int entity)
{
	if (entity <= MaxClients)
	{
		return;
	}
	int ref = EntIndexToEntRef(entity);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_iLight[client] == ref)
		{
			g_iLight[client] = INVALID_ENT_REFERENCE;
		}
	}
}

/** player_spawn: glowing dust wears off on respawn (legacy pre-hook); Saxxy stays gold. */
void Player_OnSpawn(int client)
{
	if (g_bGlowingDust[client])
	{
		Player_RemoveLight(client);
	}
	if (g_bSaxxy[client] && g_bAttrib)
	{
		TF2Attrib_SetByName(client, "turn to gold", 1.0);
	}
}

/* ------------------------------- inflatables ------------------------------ */

bool Player_Inflatable(int client, const char[] fn)
{
	if (StrEqual(fn, "Item_InflatableHead"))
	{
		g_flHeadScale[client] = 2.0;
	}
	else if (StrEqual(fn, "Item_InflatableHands"))
	{
		g_flHandsScale[client] = 2.0;
	}
	else
	{
		g_flTorsoScale[client] = 2.0;
	}
	return true;
}

/**
 * Legacy OnGameFrame: keep inflated body parts (cached floats only). While a
 * Deflator runs every living head is written small instead, inflated ones
 * too; they are written big again on the first frame after it ends.
 */
void Player_OnGameFrame()
{
	bool deflating = g_bDeflating;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!deflating && g_flHeadScale[client] <= 1.0 && g_flHandsScale[client] <= 1.0 && g_flTorsoScale[client] <= 1.0)
		{
			continue;
		}
		if (!IsClientInGame(client) || !IsPlayerAlive(client))
		{
			continue;
		}
		if (deflating)
		{
			SetEntPropFloat(client, Prop_Send, "m_flHeadScale", DEFLATOR_HEAD_SCALE);
		}
		else if (g_flHeadScale[client] > 1.0)
		{
			SetEntPropFloat(client, Prop_Send, "m_flHeadScale", g_flHeadScale[client]);
		}
		if (g_flHandsScale[client] > 1.0)
		{
			SetEntPropFloat(client, Prop_Send, "m_flHandScale", g_flHandsScale[client]);
		}
		if (g_flTorsoScale[client] > 1.0)
		{
			SetEntPropFloat(client, Prop_Send, "m_flTorsoScale", g_flTorsoScale[client]);
		}
	}
}

/* ------------------------------ The Designer ------------------------------ */

/** The next chat line of the player is shown on everyone's HUD (via titan-chat). */
bool Player_Designer(int client)
{
	if (!g_bChat || !TitanChat_CaptureInput(client, Player_OnDesignerInput, GetClientUserId(client), 60.0))
	{
		return false;
	}
	g_bDesignerWaiting[client] = true;
	Panel panel = new Panel();
	panel.DrawItem("The next message you send to the server\nwill be printed on everyone's hud.", ITEMDRAW_RAWLINE);
	panel.Send(client, Titan_MenuHandler_Close, 5);
	delete panel;
	Titan_PrintPlain(client, "The next message you send to the server will be printed on everyone's hud.");
	return true;
}

public void Player_OnDesignerInput(int client, const char[] text, any userid)
{
	if (client == 0 || GetClientUserId(client) != userid)
	{
		return;
	}
	g_bDesignerWaiting[client] = false;
	if (text[0] == '\0')
	{
		return;
	}
	char line[192];
	strcopy(line, sizeof(line), text);
	TitanAPI_SanitizeRemoteText(line, sizeof(line));
	SetHudTextParams(0.1, 0.8, 5.0, 255, 255, 255, 255);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Cons_IsHuman(i))
		{
			ShowSyncHudText(i, g_hDesignerHud, "%N: %s", client, line);
		}
	}
}

/* ------------------------------- Space Warp ------------------------------- */

bool Player_IsTeleporting(int client)
{
	return g_bTeleporting[client];
}

void Player_OnDeath(int client)
{
	g_bTeleporting[client] = false;
}

/** Charge 3.4 s, vanish, respawn with a zoom-in (legacy spacewarp.sp). */
bool Player_SpaceWarp(int client)
{
	if (!IsPlayerAlive(client) || GetClientTeam(client) < 2 || g_bTeleporting[client]
		|| GetEntPropEnt(client, Prop_Send, "m_hGroundEntity") == -1)
	{
		return false;
	}
	g_bTeleporting[client] = true;
	float pos[3];
	GetClientAbsOrigin(client, pos);
	pos[2] += 45.0;
	TF2_StunPlayer(client, 99999.0, _, TF_STUNFLAG_BONKSTUCK | TF_STUNFLAG_NOSOUNDOREFFECT);
	Cons_Particle(pos, PRTCL_CHARGE, 4.5);
	EmitAmbientSound(SOUND_CHARGE, pos, client, _, _, _, 150);
	CreateTimer(3.376 + 1.024, Timer_WarpVanish, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	return true;
}

static void Player_Fade(int client, int duration, int hold, int flags, int alpha)
{
	Handle message = StartMessageOne("Fade", client);
	if (message == null)
	{
		return;
	}
	BfWrite bf = UserMessageToBfWrite(message);
	bf.WriteShort(duration);
	bf.WriteShort(hold);
	bf.WriteShort(flags);
	bf.WriteByte(255);
	bf.WriteByte(255);
	bf.WriteByte(255);
	bf.WriteByte(alpha);
	EndMessage();
}

public Action Timer_WarpVanish(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || !g_bTeleporting[client])
	{
		return Plugin_Stop;
	}
	float pos[3];
	GetClientAbsOrigin(client, pos);
	pos[2] += 40.0;
	Cons_Particle(pos, "ghost_appearation", 2.0);
	Cons_Particle(pos, PRTCL_DISAPPEAR, 6.1);
	EmitAmbientSound(SOUND_DISAPPEAR, pos, client);
	Player_Fade(client, 1024, 256, 18, 255);
	CreateTimer(1.024, Timer_WarpComplete, userid, TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Stop;
}

public Action Timer_WarpComplete(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || !g_bTeleporting[client])
	{
		return Plugin_Stop;
	}
	TF2_RespawnPlayer(client);
	TF2_StunPlayer(client, 1.0, _, TF_STUNFLAG_BONKSTUCK | TF_STUNFLAG_NOSOUNDOREFFECT);
	Titan_ScreenShake(client, 30.0, 0.5);
	// The zoom eases back to the field of view the player has now: the game's
	// own, or their `!fov` setting, which titan-players put back on this spawn
	// (#560: the old warp used the game's fov_desired and could leave the
	// player's view and default field of view apart, which changes mouse speed).
	g_iDefaultFOV[client] = GetEntProp(client, Prop_Send, "m_iDefaultFOV");
	if (g_iDefaultFOV[client] > 0)
	{
		SDKUnhook(client, SDKHook_PreThink, Player_PerformZoom);
		g_iFOV[client] = g_iDefaultFOV[client] + 60;
		if (g_iFOV[client] > 160 && g_iDefaultFOV[client] < 160)
		{
			g_iFOV[client] = 160; // a wide `!fov` (up to 130) still starts from a sane view
		}
		SetEntProp(client, Prop_Send, "m_iFOV", g_iFOV[client]);
		SetEntProp(client, Prop_Send, "m_iDefaultFOV", g_iDefaultFOV[client]);
		SDKHook(client, SDKHook_PreThink, Player_PerformZoom);
	}
	float pos[3];
	GetClientAbsOrigin(client, pos);
	pos[2] += 40.0;
	Cons_Particle(pos, "ghost_appearation", 2.0);
	Cons_Particle(pos, PRTCL_APPEAR, 6.1);
	EmitAmbientSound(SOUND_APPEAR, pos, client);
	Player_Fade(client, 128, 204, 1, 100);
	g_bTeleporting[client] = false;
	return Plugin_Stop;
}

/**
 * Legacy PerformZoom: ease the FOV back to the player's default. A death or a
 * Sniper scope ends it at once; a scope keeps its own zoom.
 */
public void Player_PerformZoom(int client)
{
	bool scoped = TF2_IsPlayerInCondition(client, TFCond_Zoomed);
	if (g_iDefaultFOV[client] <= 0 || g_iDefaultFOV[client] >= g_iFOV[client] || scoped || !IsPlayerAlive(client))
	{
		SDKUnhook(client, SDKHook_PreThink, Player_PerformZoom);
		if (g_iDefaultFOV[client] <= 0)
		{
			return;
		}
		SetEntProp(client, Prop_Send, "m_iDefaultFOV", g_iDefaultFOV[client]);
		if (!scoped)
		{
			SetEntProp(client, Prop_Send, "m_iFOV", g_iDefaultFOV[client]);
		}
		g_iFOV[client] = g_iDefaultFOV[client];
		return;
	}
	g_iFOV[client] -= 2;
	SetEntProp(client, Prop_Send, "m_iFOV", g_iFOV[client]);
	SetEntProp(client, Prop_Send, "m_iDefaultFOV", g_iFOV[client]);
}
