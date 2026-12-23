// titan-mvm: what a charged robot looks like (#883, #1461). charge.sp says which robot is
// charged, this file dresses it in its tier's colour (its name: charge-name.sp):
// - a tint;
// - an outline (stock tf_glow in its "only when visible" mode, so it never shows through a wall);
// - fire over its whole body: the stock particle systems of g_sChargeFires (charge-pure.sp). Only
//   titan_mvm_charge_particles robots burn at once, the strongest tiers first, so a full wave
//   stays light for the players' games; 0 switches the fire off on its own.
// A cloaked, disguised or invisible robot (Spies) wears none of it until it shows itself.
// Everything goes on death, on a new life, on leaving and when the plugin unloads.
//
// The fire is only a picture: TF2's burning condition is never set, so there is no burn damage, no
// burning sound and no crit from weapons that crit burning targets. It costs no entity. Like the
// snow (titan-seasonal/weather_snow.sp) it is a TFParticleEffect temp entity attached to the
// robot and sent to one player at a time. The robot itself has to carry it: these systems place
// their flames on the hitboxes of the player they are attached to, so the flames sit on the head,
// chest, arms and legs, follow the animation and spread with the robot's size. On an
// info_particle_system, which has no hitboxes, they would all start in one point at the feet.
//
// A game drops an effect for a robot it is not being sent at that moment, so a player gets the fire
// once the robot was in their view range on two checks in a row, and again every
// LOOK_FIRE_SECONDS: that also mends a send that got lost. Every send takes the robot's older
// particles off first, so fires never pile up; its glowing eyes go with them.
//
// Each tier's spawns are logged, and the moment its fire starts, at most one line of each per tier
// every LOOK_LOG_SECONDS.

#define LOOK_LOG_SECONDS 30.0
#define LOOK_FIRE_SECONDS 10.0
#define LOOK_ATTACH_FOLLOW 1 // PATTACH_ABSORIGIN_FOLLOW
#define LOOK_STOP_EFFECT "ParticleEffectStop"
// Where a fire would go in the game of a player who has never been sent the robot: off the map.
#define LOOK_NOWHERE -16000.0
// What is known of one player's view of one robot's fire.
#define LOOK_VIEW_NEAR (1 << 0) // the robot was in their view range on the last check
#define LOOK_VIEW_LIT (1 << 1)  // the fire was sent to them
#define LOOK_VIEW_STOP (1 << 2) // it was stopped: say so once more, in case that got lost
// tf_glow's Mode: 0 always, 1 only behind something, 2 only in view.
#define LOOK_GLOW_IN_VIEW "2"

ConVar g_cvLookGlow;
ConVar g_cvLookParticles;

static int g_iLookGlow[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
static bool g_bLookFire[MAXPLAYERS + 1];         // this robot has one of the few fires
static float g_fLookFireNext[MAXPLAYERS + 1];    // when everyone near it gets the fire again
static int g_iLookView[MAXPLAYERS + 1][MAXPLAYERS + 1]; // [robot][player], LOOK_VIEW_ bits
static int g_iLookFireIndex[CHARGE_FIRES];       // in the ParticleEffectNames table
static int g_iLookStopIndex = INVALID_STRING_INDEX;
static bool g_bLookFireReady;
static float g_fLookLogAt[CHARGE_TIERS];
static float g_fLookFireLogAt[CHARGE_TIERS];

void Look_Init()
{
	g_cvLookGlow = CreateConVar("titan_mvm_charge_glow", "1", "Charged robots have an outline in their tier's colour, only while they are in view (0 off)", _, true, 0.0, true, 1.0);
	g_cvLookParticles = CreateConVar("titan_mvm_charge_particles", "4", "Most charged robots with fire over their whole body at once, strongest tiers first (0 off: the tint and outline stay)", _, true, 0.0, true, 24.0);
	Name_Init();
}

void Look_OnMapStart()
{
	g_iLookStopIndex = Look_EffectIndex(LOOK_STOP_EFFECT);
	g_bLookFireReady = g_iLookStopIndex != INVALID_STRING_INDEX; // never a fire that cannot be put out
	for (int fire = 0; fire < CHARGE_FIRES; fire++)
	{
		g_iLookFireIndex[fire] = Titan_PrecacheParticle(g_sChargeFires[fire]);
		if (g_iLookFireIndex[fire] == INVALID_STRING_INDEX)
		{
			g_bLookFireReady = false;
		}
	}
	for (int tier = 0; tier < CHARGE_TIERS; tier++)
	{
		g_fLookLogAt[tier] = 0.0;
		g_fLookFireLogAt[tier] = 0.0;
	}
	for (int client = 0; client <= MAXPLAYERS; client++)
	{
		g_bLookFire[client] = false;
		g_fLookFireNext[client] = 0.0;
		Look_ForgetViewer(client);
	}
	LogMessage("Charged robots: body fire %s (about %d particles Overclocked, %d Australium, %d Cursed; at most %d robots at once)",
		g_bLookFireReady ? "ready" : "NOT available, a particle name table is full",
		Charge_FireParticles(CHARGE_OVER), Charge_FireParticles(CHARGE_MEGA), Charge_FireParticles(CHARGE_CHAOS), g_cvLookParticles.IntValue);
}

/** Only the state: on a map change the entities are gone already. */
void Look_Forget(int client)
{
	g_iLookGlow[client] = INVALID_ENT_REFERENCE;
	g_bLookFire[client] = false;
	Name_Forget(client);
}

/** A player left: whoever takes their place has been sent no fire yet. */
void Look_ForgetViewer(int viewer)
{
	for (int client = 0; client <= MAXPLAYERS; client++)
	{
		g_iLookView[client][viewer] = 0;
	}
}

/** A robot was just charged: its look, and the log line of its tier. */
void Look_Start(int client, int tier, const char[] label)
{
	if (!Look_Hidden(client))
	{
		SetEntityRenderColor(client, g_iChargeColor[tier][0], g_iChargeColor[tier][1], g_iChargeColor[tier][2], 255);
	}
	Name_Set(client, tier, label);
	Look_Refresh(client);
	Look_ShareParticles();
	float now = GetGameTime();
	if (Charge_NoticeDue(now, g_fLookLogAt[tier], LOOK_LOG_SECONDS))
	{
		g_fLookLogAt[tier] = now + LOOK_LOG_SECONDS;
		LogMessage("Charged robots: %s %s spawned on wave %d (outline %s, body fire %s, name %s)", g_sChargeNames[tier], label, Mvm_CurrentWave(),
			Look_Entity(g_iLookGlow[client]) != -1 ? "on" : "off", g_bLookFire[client] ? "on" : "off", Name_Shown(client) ? "on" : "off");
	}
}

/** Takes the whole look off a robot of `tier` (0: only what is left of an earlier one). */
void Look_Clear(int client, int tier)
{
	Look_Kill(g_iLookGlow[client]);
	Look_Douse(client);
	Name_Remove(client);
	if (tier != CHARGE_NONE && IsClientInGame(client))
	{
		Look_Untint(client, tier);
	}
}

/** Every second for a living charged robot: hidden while it hides, dressed again after. */
void Look_Refresh(int client)
{
	int tier = g_iChargeTier[client];
	if (Look_Hidden(client))
	{
		Look_Clear(client, tier);
		return;
	}
	int r, g, b, a;
	GetEntityRenderColor(client, r, g, b, a);
	if (r == 255 && g == 255 && b == 255)
	{
		SetEntityRenderColor(client, g_iChargeColor[tier][0], g_iChargeColor[tier][1], g_iChargeColor[tier][2], a);
	}
	if (!g_cvLookGlow.BoolValue)
	{
		Look_Kill(g_iLookGlow[client]);
	}
	else if (Look_Entity(g_iLookGlow[client]) == -1)
	{
		Look_CreateGlow(client, tier);
	}
	Name_Refresh(client, tier);
}

/** Hands the few fires to the strongest robots that show themselves; the others lose theirs. */
void Look_ShareParticles()
{
	int tiers[MAXPLAYERS + 1];
	bool give[MAXPLAYERS + 1];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_bLookFireReady && g_iChargeTier[client] != CHARGE_NONE && IsClientInGame(client) && IsPlayerAlive(client) && !Look_Hidden(client))
		{
			tiers[client] = g_iChargeTier[client];
		}
	}
	Charge_PickEffects(tiers, g_bLookFire, give, MaxClients + 1, g_cvLookParticles.IntValue);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!give[client])
		{
			Look_Douse(client);
		}
		else if (!g_bLookFire[client])
		{
			g_bLookFire[client] = true; // Look_SendFire shows it
			g_fLookFireNext[client] = 0.0;
		}
	}
}

/** Every second: shows each burning robot's fire to the players near it, and repeats the last stops. */
void Look_SendFire()
{
	float now = GetGameTime();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_bLookFire[client])
		{
			Look_Burn(client, g_iChargeTier[client], now);
			continue;
		}
		for (int viewer = 1; viewer <= MaxClients; viewer++)
		{
			Look_StopAgain(client, viewer);
		}
	}
}

/** Sends the fire to every player near this robot who has not got it, and at times to all of them. */
static void Look_Burn(int client, int tier, float now)
{
	bool again = now >= g_fLookFireNext[client];
	if (again)
	{
		g_fLookFireNext[client] = now + LOOK_FIRE_SECONDS;
	}
	float at[3];
	GetClientEyePosition(client, at);
	int near[MAXPLAYERS + 1];
	bool isNear[MAXPLAYERS + 1];
	int count = GetClientsInRange(at, RangeType_Visibility, near, sizeof(near));
	for (int index = 0; index < count; index++)
	{
		isNear[near[index]] = true;
	}
	int had = 0;
	int sent = 0;
	for (int viewer = 1; viewer <= MaxClients; viewer++)
	{
		int view = g_iLookView[client][viewer];
		if (view & LOOK_VIEW_LIT)
		{
			had++;
		}
		if (!isNear[viewer] || !IsClientInGame(viewer) || IsFakeClient(viewer))
		{
			g_iLookView[client][viewer] = view & ~LOOK_VIEW_NEAR;
			Look_StopAgain(client, viewer);
			continue;
		}
		if ((view & LOOK_VIEW_NEAR) && (again || !(view & LOOK_VIEW_LIT)))
		{
			Look_StartFire(client, tier, viewer);
			g_iLookView[client][viewer] = LOOK_VIEW_NEAR | LOOK_VIEW_LIT; // it took any older fire off
			sent++;
			continue;
		}
		g_iLookView[client][viewer] = view | LOOK_VIEW_NEAR;
		Look_StopAgain(client, viewer);
	}
	if (sent > 0 && had == 0 && Charge_NoticeDue(now, g_fLookFireLogAt[tier], LOOK_LOG_SECONDS))
	{
		g_fLookFireLogAt[tier] = now + LOOK_LOG_SECONDS;
		LogMessage("Charged robots: body fire started on %s %N for %d players (%d effects, about %d particles, 0 entities)",
			g_sChargeNames[tier], client, sent, Charge_FireSystems(tier), Charge_FireParticles(tier));
	}
}

/** The fire of `tier` on this robot, in one player's game only. */
static void Look_StartFire(int client, int tier, int viewer)
{
	float zero[3];
	bool first = true;
	for (int fire = 0; fire < CHARGE_FIRES; fire++)
	{
		if (g_iChargeFireTier[fire] != tier)
		{
			continue;
		}
		TE_Start("TFParticleEffect");
		TE_WriteFloat("m_vecOrigin[0]", LOOK_NOWHERE);
		TE_WriteFloat("m_vecOrigin[1]", LOOK_NOWHERE);
		TE_WriteFloat("m_vecOrigin[2]", LOOK_NOWHERE);
		TE_WriteFloat("m_vecStart[0]", 0.0); // the offset from the robot
		TE_WriteFloat("m_vecStart[1]", 0.0);
		TE_WriteFloat("m_vecStart[2]", 0.0);
		TE_WriteVector("m_vecAngles", zero);
		TE_WriteNum("m_iParticleSystemIndex", g_iLookFireIndex[fire]);
		TE_WriteNum("entindex", client);
		TE_WriteNum("m_iAttachType", LOOK_ATTACH_FOLLOW);
		TE_WriteNum("m_iAttachmentPointIndex", 0);
		TE_WriteNum("m_bResetParticles", first ? 1 : 0); // the first takes the older ones off
		TE_WriteNum("m_bCustomColors", 0);
		TE_WriteNum("m_bControlPoint1", 0);
		TE_SendToClient(viewer);
		first = false;
	}
}

/** Puts this robot's fire out for every player who was sent it (flames in the air finish). */
static void Look_Douse(int client)
{
	if (!g_bLookFire[client])
	{
		return;
	}
	g_bLookFire[client] = false;
	for (int viewer = 1; viewer <= MaxClients; viewer++)
	{
		bool lit = (g_iLookView[client][viewer] & LOOK_VIEW_LIT) != 0;
		if (lit)
		{
			Look_StopFire(client, viewer);
			g_iLookView[client][viewer] = LOOK_VIEW_STOP;
		}
		else
		{
			g_iLookView[client][viewer] &= LOOK_VIEW_STOP;
		}
	}
}

/** The second stop, a check after the first. */
static void Look_StopAgain(int client, int viewer)
{
	if (g_iLookView[client][viewer] & LOOK_VIEW_STOP)
	{
		g_iLookView[client][viewer] &= ~LOOK_VIEW_STOP;
		Look_StopFire(client, viewer);
	}
}

static void Look_StopFire(int client, int viewer)
{
	if (g_iLookStopIndex == INVALID_STRING_INDEX || !IsClientInGame(viewer) || IsFakeClient(viewer))
	{
		return;
	}
	TE_Start("EffectDispatch");
	TE_WriteNum("entindex", client);
	TE_WriteNum("m_iEffectName", g_iLookStopIndex);
	TE_SendToClient(viewer);
}

/** The index of a client effect in the EffectDispatch table (added when missing), or INVALID_STRING_INDEX. */
static int Look_EffectIndex(const char[] name)
{
	int table = FindStringTable("EffectDispatch");
	if (table == INVALID_STRING_TABLE)
	{
		return INVALID_STRING_INDEX;
	}
	int index = FindStringIndex(table, name);
	if (index == INVALID_STRING_INDEX && GetStringTableNumStrings(table) < GetStringTableMaxStrings(table))
	{
		bool locked = LockStringTables(false);
		AddToStringTable(table, name);
		LockStringTables(locked);
		index = FindStringIndex(table, name);
	}
	return index;
}

/** A Spy robot that cloaks or disguises loses the look at once, not at the next tick. */
public void TF2_OnConditionAdded(int client, TFCond condition)
{
	if (client >= 1 && client <= MaxClients && g_iChargeTier[client] != CHARGE_NONE && Look_Hides(condition))
	{
		Look_Clear(client, g_iChargeTier[client]);
	}
}

static bool Look_Hides(TFCond condition)
{
	return condition == TFCond_Cloaked || condition == TFCond_Disguising || condition == TFCond_Disguised
		|| condition == TFCond_Stealthed || condition == TFCond_StealthedUserBuffFade;
}

static bool Look_Hidden(int client)
{
	return TF2_IsPlayerInCondition(client, TFCond_Cloaked)
		|| TF2_IsPlayerInCondition(client, TFCond_Disguising)
		|| TF2_IsPlayerInCondition(client, TFCond_Disguised)
		|| TF2_IsPlayerInCondition(client, TFCond_Stealthed)
		|| TF2_IsPlayerInCondition(client, TFCond_StealthedUserBuffFade);
}

/** tf_glow finds its target by name as it spawns: the robot gets one for that moment. */
static void Look_CreateGlow(int client, int tier)
{
	if (!Titan_CanSpawnEntity())
	{
		return;
	}
	int glow = CreateEntityByName("tf_glow");
	if (!Titan_IsValidEnt(glow))
	{
		return;
	}
	char before[128];
	GetEntPropString(client, Prop_Data, "m_iName", before, sizeof(before));
	char name[40];
	FormatEx(name, sizeof(name), "titan_mvm_charge_%d", client);
	DispatchKeyValue(client, "targetname", name);
	DispatchKeyValue(glow, "target", name);
	char color[24];
	FormatEx(color, sizeof(color), "%d %d %d 255", g_iChargeColor[tier][0], g_iChargeColor[tier][1], g_iChargeColor[tier][2]);
	DispatchKeyValue(glow, "GlowColor", color);
	DispatchKeyValue(glow, "Mode", LOOK_GLOW_IN_VIEW);
	DispatchSpawn(glow);
	DispatchKeyValue(client, "targetname", before);
	AcceptEntityInput(glow, "Enable");
	g_iLookGlow[client] = EntIndexToEntRef(glow);
}

/** The entity of `ref`, or -1 when it is gone. */
static int Look_Entity(int ref)
{
	int entity = EntRefToEntIndex(ref);
	return entity > MaxClients && IsValidEntity(entity) ? entity : -1;
}

static void Look_Kill(int &ref)
{
	int entity = Look_Entity(ref);
	if (entity != -1)
	{
		AcceptEntityInput(entity, "Kill");
	}
	ref = INVALID_ENT_REFERENCE;
}

/** Back to white, unless something else (a legend) has painted the robot since. */
static void Look_Untint(int client, int tier)
{
	int r, g, b, a;
	GetEntityRenderColor(client, r, g, b, a);
	if (r == g_iChargeColor[tier][0] && g == g_iChargeColor[tier][1] && b == g_iChargeColor[tier][2])
	{
		SetEntityRenderColor(client, 255, 255, 255, a);
	}
}
