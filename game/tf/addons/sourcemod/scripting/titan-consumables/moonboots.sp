// titan-consumables: Moon Boots (titantf/titan#935). For MOONBOOTS_SECONDS everyone
// within MOONBOOTS_RADIUS units of the user, both teams, jumps higher and falls
// slower. The area walks with the user and a ring on the ground shows it.
//
// Not the Anomaly (aoe.sp): that one stands where it was planted and sets the
// gravity of every player on the map. While an Anomaly is up Moon Boots are
// refused, and one planted later wins until it is gone.
//
// Only players inside are changed, and each gets the gravity they had back: when
// they leave the area, die, respawn, change class or disconnect, and when the
// Moon Boots end. They end with their time, the user's death, disconnect or change
// of team, the round, the map and the plugin. Gravity that something else set
// in the meantime is left alone.
//
// One pair at a time and MOONBOOTS_COOLDOWN seconds from use to use, for the server.

#define MOONBOOTS_SECONDS 60.0
#define MOONBOOTS_RADIUS 450.0
#define MOONBOOTS_GRAVITY 0.4
#define MOONBOOTS_TICK 0.25
#define MOONBOOTS_COOLDOWN 120 // seconds, for the whole server
#define MOONBOOTS_SOUND "misc/halloween/merasmus_disappear.wav"

static Handle s_hMoonTimer;
static int s_iMoonUser;  // userid of the user while they are on, 0 = off
static int s_iMoonTeam;
static int s_iMoonAt;    // GetTime() of the last use on this server, 0 = never
static int s_iMoonTicks;
static int s_iMoonTaken; // how often somebody came in, for the log
static bool s_bMoonLow[MAXPLAYERS + 1];     // has our gravity
static float s_flMoonOwn[MAXPLAYERS + 1];   // what they had before

void MoonBoots_Precache()
{
	PrecacheSound(MOONBOOTS_SOUND);
}

/** Somebody's Anomaly stands on the map. */
static bool MoonBoots_AnomalyUp()
{
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Aoe_IsActive(i, "Item_Anomaly"))
		{
			return true;
		}
	}
	return false;
}

/** Refusals before the consume: the Moon Boots are not spent. */
bool MoonBoots_CheckUsable(int client)
{
	if (s_iMoonUser != 0)
	{
		Titan_PrintPlain(client, "\x07FF4040Somebody is wearing Moon Boots already. The item was not consumed.");
		return false;
	}
	int left = Conjure_CooldownLeft(s_iMoonAt, MOONBOOTS_COOLDOWN);
	if (left > 0)
	{
		Cons_PrintCooldown(client, "Moon Boots", left);
		return false;
	}
	if (MoonBoots_AnomalyUp())
	{
		Titan_PrintPlain(client, "\x07FF4040Wait until the Anomaly is gone. The item was not consumed.");
		return false;
	}
	return true;
}

/** Applied consume. False = refund. */
bool MoonBoots_Apply(int client)
{
	if (s_iMoonUser != 0 || Conjure_CooldownLeft(s_iMoonAt, MOONBOOTS_COOLDOWN) > 0 || MoonBoots_AnomalyUp())
	{
		return false; // somebody else's went first
	}
	s_iMoonUser = GetClientUserId(client);
	s_iMoonTeam = GetClientTeam(client);
	s_iMoonAt = GetTime();
	s_iMoonTicks = 0;
	s_iMoonTaken = 0;
	s_hMoonTimer = CreateTimer(MOONBOOTS_TICK, Timer_MoonBoots, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	MoonBoots_Area(client);
	EmitSoundToAll(MOONBOOTS_SOUND, client);
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s put on \x07008EC1Moon Boots\x01: low gravity around them for %d seconds!", name, RoundToFloor(MOONBOOTS_SECONDS));
	LogMessage("Moon Boots: %L put them on for %.0f seconds", client, MOONBOOTS_SECONDS);
	return true;
}

public Action Timer_MoonBoots(Handle timer)
{
	int client = GetClientOfUserId(s_iMoonUser);
	s_iMoonTicks++;
	bool here = client > 0 && Field_IsSame(client, s_iMoonUser, s_iMoonTeam) && IsPlayerAlive(client);
	if (!here || s_iMoonTicks * MOONBOOTS_TICK >= MOONBOOTS_SECONDS)
	{
		s_hMoonTimer = null; // this timer ends now; MoonBoots_End must not kill it
		MoonBoots_End(here ? "time is up" : "the user is gone");
		return Plugin_Stop;
	}
	MoonBoots_Area(client);
	return Plugin_Continue;
}

/** Low gravity for who is inside, their own for who is not, and the ring. */
static void MoonBoots_Area(int user)
{
	float middle[3], at[3];
	GetClientAbsOrigin(user, middle);
	bool off = MoonBoots_AnomalyUp();
	for (int i = 1; i <= MaxClients; i++)
	{
		bool inside = false;
		if (!off && Cons_IsValid(i) && IsPlayerAlive(i) && GetClientTeam(i) >= 2)
		{
			GetClientAbsOrigin(i, at);
			inside = GetVectorDistance(middle, at) <= MOONBOOTS_RADIUS;
		}
		if (inside)
		{
			MoonBoots_Take(i);
		}
		else
		{
			MoonBoots_Give(i);
		}
	}
	if (off || s_iMoonTicks % 2 != 0)
	{
		return;
	}
	// The temp entity takes the width of the ring, not its radius.
	float width = MOONBOOTS_RADIUS * 2.0;
	middle[2] += 8.0;
	TE_SetupBeamRingPoint(middle, width - 1.0, width, g_iBeamSprite, g_iHaloSprite, 0, 15, MOONBOOTS_TICK * 2.0 + 0.1, 6.0, 0.0, { 170, 200, 255, 220 }, 0, 0);
	TE_SendToAll();
}

static bool MoonBoots_IsOurs(int client)
{
	return FloatAbs(GetEntityGravity(client) - MOONBOOTS_GRAVITY) < 0.001;
}

/** The gravity Moon Boots hold this player at, 0.0 for none. */
float MoonBoots_HeldGravity(int client)
{
	return s_bMoonLow[client] ? MOONBOOTS_GRAVITY : 0.0;
}

/** The player is inside. Somebody who is lighter already keeps that. */
static void MoonBoots_Take(int client)
{
	if (MoonBoots_IsOurs(client))
	{
		return;
	}
	float own = GetEntityGravity(client); // 0.0 is TF2's normal gravity too
	if (own > 0.0 && own < MOONBOOTS_GRAVITY)
	{
		s_bMoonLow[client] = false;
		return;
	}
	if (!s_bMoonLow[client])
	{
		s_iMoonTaken++;
	}
	s_bMoonLow[client] = true;
	s_flMoonOwn[client] = own > 0.0 ? own : 1.0;
	SetEntityGravity(client, MOONBOOTS_GRAVITY);
}

/** The player's own gravity again, unless something else set another one since. */
static void MoonBoots_Give(int client)
{
	if (!s_bMoonLow[client])
	{
		return;
	}
	s_bMoonLow[client] = false;
	if (IsClientInGame(client) && MoonBoots_IsOurs(client))
	{
		SetEntityGravity(client, s_flMoonOwn[client]);
	}
}

void MoonBoots_OnDeath(int client)
{
	MoonBoots_Give(client);
	if (s_iMoonUser != 0 && GetClientOfUserId(s_iMoonUser) == client)
	{
		MoonBoots_End("the user died");
	}
}

/** A new life or class starts with its own gravity; the next tick looks again. */
void MoonBoots_OnSpawn(int client)
{
	MoonBoots_Give(client);
}

void MoonBoots_ResetClient(int client)
{
	MoonBoots_Give(client);
	if (s_iMoonUser != 0 && GetClientOfUserId(s_iMoonUser) == client)
	{
		MoonBoots_End("the user left");
	}
}

/** Take the area away and give everyone their own gravity back. */
void MoonBoots_End(const char[] reason)
{
	if (s_iMoonUser == 0)
	{
		return;
	}
	int client = GetClientOfUserId(s_iMoonUser);
	s_iMoonUser = 0;
	Titan_ClearTimer(s_hMoonTimer);
	for (int i = 1; i <= MaxClients; i++)
	{
		MoonBoots_Give(i);
	}
	if (client > 0 && IsClientInGame(client))
	{
		Titan_PrintPlain(client, "Your \x07008EC1Moon Boots\x01 are used up.");
	}
	LogMessage("Moon Boots: over after %.0f seconds, felt %d times (%s)", s_iMoonTicks * MOONBOOTS_TICK, s_iMoonTaken, reason);
}

/** The players go with the map and TIMER_FLAG_NO_MAPCHANGE closes the timer. */
void MoonBoots_OnMapEnd()
{
	if (s_iMoonUser != 0)
	{
		s_hMoonTimer = null;
		MoonBoots_End("the map ended");
	}
	s_iMoonAt = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		s_bMoonLow[i] = false;
	}
}
