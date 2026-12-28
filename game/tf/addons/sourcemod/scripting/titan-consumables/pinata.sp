// titan-consumables: the Piñata (titantf/titan#935). A stock jack-o'-lantern
// (unscaled, so its hitboxes match what players see, #925) hangs where the
// user aims, at most PINATA_REACH away. Anyone can hit it; after PINATA_HEALTH
// damage it breaks with confetti and a party horn and spills the same total
// every time for everyone nearby (titan-supply's TitanSupply_SpillChestLoot:
// 8 gems, 6 XP badges of 200 XP, 3 gold bars for show, #1770). The server
// counts the pieces and pays what nobody picks up to the user. Left alone
// for PINATA_LIFETIME seconds it bursts by itself; the end of a round puts it
// away, and all its loot goes to the user (#3915). One live piñata per server.
// Refused (not spent) while dead, while one hangs, without a clear spot (wall,
// player in the way), when titan-supply is not loaded and during the server
// cooldown (titan_consumables_pinata_cooldown, from the last one hung).
// Off in MvM, Attack on Teufort and Dodgeball (Slots_ModeAllows).

#define PINATA_MODEL "models/props_halloween/jackolantern_01.mdl"
#define PINATA_NATIVE "TitanSupply_SpillChestLoot"
#define PINATA_HEALTH 600.0
#define PINATA_HIT_MAX 150.0   // one hit takes at most this much (crits, stickies)
#define PINATA_REACH 300.0
#define PINATA_LIFETIME 120.0
#define PINATA_GAP 160         // least seconds between two: the pieces of the one before are gone
#define PINATA_TOTAL "8 gems and 1,200 XP" // packages/contracts/src/pinata.ts: change both together
#define PINATA_UNSPILLED ". Its " ... PINATA_TOTAL ... " go to the player who hung it in about 10 minutes."
#define PINATA_ANNOTATION 9351 // show_annotation id
#define PINATA_BREAK_SOUND "ui/itemcrate_smash_ultrarare_short.wav"

static int s_iPinataRef = INVALID_ENT_REFERENCE;
static int s_iPinataAt;          // GetTime() of the last one hung (0 = never)
static float s_flPinataHealth;
static int s_iPinataSerial;      // bursts only the piñata its timer was made for

void Pinata_Init()
{
	HookEvent("teamplay_round_win", Pinata_OnRoundOver, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_stalemate", Pinata_OnRoundOver, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_start", Pinata_OnRoundOver, EventHookMode_PostNoCopy); // TF2 removed the prop by now
}

/** No loot may lie on the floor after a round: the server pays it to the user (PINATA_SETTLE_SECONDS). */
public void Pinata_OnRoundOver(Event event, const char[] name, bool dontBroadcast)
{
	if (s_iPinataRef == INVALID_ENT_REFERENCE)
	{
		return;
	}
	Pinata_Remove();
	s_iPinataRef = INVALID_ENT_REFERENCE;
	s_iPinataSerial++;
	Titan_PrintPlainAll("The round is over before the \x07E040A0Piñata\x01 broke%s", PINATA_UNSPILLED);
	LogMessage("Piñata: put away at the end of the round (loot goes to its user)");
}

void Pinata_Precache()
{
	s_iPinataRef = INVALID_ENT_REFERENCE; // the prop died with the map
	s_iPinataSerial++;
	PrecacheModel(PINATA_MODEL);
	PrecacheSound(PINATA_BREAK_SOUND);
}

static bool Pinata_Available()
{
	return GetFeatureStatus(FeatureType_Native, PINATA_NATIVE) == FeatureStatus_Available;
}

/** Seconds until another may hang: the server cooldown, at least PINATA_GAP. */
static int Pinata_CooldownLeft()
{
	int left = Cons_CooldownLeft(s_iPinataAt, g_cvPinataCooldown);
	int gap = s_iPinataAt == 0 ? 0 : s_iPinataAt + PINATA_GAP - GetTime();
	return gap > left ? gap : left;
}

static int Pinata_Live()
{
	return EntRefToEntIndex(s_iPinataRef);
}

/** Plugin unload: nobody could break it any more. */
void Pinata_Remove()
{
	int pinata = Pinata_Live();
	if (pinata > MaxClients)
	{
		RemoveEntity(pinata);
	}
}

/** Where the piñata would hang (its model origin, the bottom). False when there is no clear spot. */
static bool Pinata_Spot(int client, float spot[3])
{
	float eye[3], aim[3], dir[3];
	GetClientEyePosition(client, eye);
	if (!Cons_AimPoint(client, aim))
	{
		return false;
	}
	SubtractVectors(aim, eye, dir);
	if (GetVectorLength(dir) > PINATA_REACH)
	{
		NormalizeVector(dir, dir);
		ScaleVector(dir, PINATA_REACH);
		AddVectors(eye, dir, aim);
	}
	// rest on the floor when the aim is close above it, else hang centred on the aim
	float below[3];
	below = aim;
	below[2] -= 64.0;
	spot[0] = aim[0];
	spot[1] = aim[1];
	spot[2] = aim[2] - 24.0; // the model is about 50 units tall, origin at its bottom
	TR_TraceRayFilter(aim, below, MASK_PLAYERSOLID, RayType_EndPoint, Cons_TraceIgnorePlayers);
	if (TR_DidHit())
	{
		float ground[3];
		TR_GetEndPosition(ground);
		if (ground[2] + 1.0 > spot[2])
		{
			spot[2] = ground[2] + 1.0;
		}
	}
	float mins[3] = { -26.0, -26.0, 0.0 };
	float maxs[3] = { 26.0, 26.0, 49.0 };
	TR_TraceHull(spot, spot, mins, maxs, MASK_PLAYERSOLID); // walls and players in the way
	return !TR_DidHit();
}

/** Refusals before the consume: the Piñata is not spent. */
bool Pinata_CheckUsable(int client)
{
	float spot[3];
	if (!IsPlayerAlive(client))
	{
		Titan_PrintPlain(client, "\x07FF4040You must be alive to use this. The item was not consumed.");
	}
	else if (!Pinata_Available())
	{
		Titan_PrintPlain(client, "\x07FF4040Piñatas are not available on this server right now. The item was not consumed.");
	}
	else if (Pinata_Live() > MaxClients)
	{
		Titan_PrintPlain(client, "\x07FF4040A Piñata is already hanging on this server. Break it first! The item was not consumed.");
	}
	else if (Pinata_CooldownLeft() > 0)
	{
		Cons_PrintCooldown(client, "Piñata", Pinata_CooldownLeft());
	}
	else if (!Pinata_Spot(client, spot))
	{
		Titan_PrintPlain(client, "\x07FF4040There is no room for a Piñata there. Aim at an open spot nearby. The item was not consumed.");
	}
	else
	{
		return true;
	}
	return false;
}

/** Applied consume: the piñata hangs where the user aims. False = refund. */
bool Pinata_Apply(int client)
{
	float spot[3];
	if (!IsPlayerAlive(client) || !Pinata_Available() || Pinata_Live() > MaxClients
		|| Pinata_CooldownLeft() > 0 || !Pinata_Spot(client, spot) || !Cons_CanSpawnEntity())
	{
		return false;
	}
	int pinata = CreateEntityByName("prop_dynamic_override");
	if (!IsValidEntity(pinata))
	{
		return false;
	}
	float ang[3];
	GetClientEyeAngles(client, ang);
	ang[0] = 0.0;
	ang[1] += 180.0; // faces the user
	ang[2] = 0.0;
	DispatchKeyValue(pinata, "targetname", "titan_pinata");
	DispatchKeyValue(pinata, "model", PINATA_MODEL);
	DispatchKeyValue(pinata, "solid", "2");
	DispatchKeyValueVector(pinata, "origin", spot);
	DispatchKeyValueVector(pinata, "angles", ang);
	DispatchSpawn(pinata);
	SetEntProp(pinata, Prop_Data, "m_takedamage", 2);
	SetEntProp(pinata, Prop_Data, "m_iHealth", 100000);
	SDKHook(pinata, SDKHook_OnTakeDamage, Hook_PinataDamage);
	TeleportEntity(pinata, spot, NULL_VECTOR, NULL_VECTOR);

	s_iPinataRef = EntIndexToEntRef(pinata);
	s_flPinataHealth = PINATA_HEALTH;
	s_iPinataAt = GetTime();
	s_iPinataSerial++;
	CreateTimer(PINATA_LIFETIME, Timer_PinataBursts, s_iPinataSerial, TIMER_FLAG_NO_MAPCHANGE);
	Pinata_Annotate(pinata, spot);
	EmitGameSoundToAll(PARTY_HORN, pinata);
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s hung a \x07E040A0Piñata\x01: break it open%s!", name, TitanNoPay_Is() ? "" : " for " ... PINATA_TOTAL);
	LogMessage("Piñata: %L hung one at %.0f %.0f %.0f", client, spot[0], spot[1], spot[2]);
	return true;
}

static void Pinata_Annotate(int pinata, const float spot[3])
{
	Event annotation = CreateEvent("show_annotation");
	if (annotation == null)
	{
		return;
	}
	annotation.SetString("text", "Break the piñata!");
	annotation.SetString("play_sound", "misc/null.wav");
	annotation.SetFloat("worldPosX", spot[0]);
	annotation.SetFloat("worldPosY", spot[1]);
	annotation.SetFloat("worldPosZ", spot[2] + 60.0);
	annotation.SetFloat("lifetime", 10.0);
	annotation.SetInt("id", PINATA_ANNOTATION);
	annotation.SetInt("follow_entindex", pinata);
	annotation.Fire();
}

/** Hits from players wear the piñata down; it never takes real damage. */
public Action Hook_PinataDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	if (!Cons_IsValid(attacker) || EntIndexToEntRef(victim) != s_iPinataRef || s_flPinataHealth <= 0.0)
	{
		return Plugin_Handled;
	}
	s_flPinataHealth -= damage > PINATA_HIT_MAX ? PINATA_HIT_MAX : damage;
	if (s_flPinataHealth <= 0.0)
	{
		RequestFrame(Frame_PinataBreak, GetClientUserId(attacker));
	}
	return Plugin_Handled;
}

public void Frame_PinataBreak(int userid)
{
	Pinata_Break(GetClientOfUserId(userid));
}

public Action Timer_PinataBursts(Handle timer, int serial)
{
	if (serial == s_iPinataSerial)
	{
		Pinata_Break(0);
	}
	return Plugin_Stop;
}

/** Confetti, a party horn and its loot; `breaker` 0 = it burst by itself. */
static void Pinata_Break(int breaker)
{
	int pinata = Pinata_Live();
	s_iPinataRef = INVALID_ENT_REFERENCE;
	s_iPinataSerial++;
	if (pinata <= MaxClients)
	{
		return;
	}
	float pos[3];
	GetEntPropVector(pinata, Prop_Data, "m_vecAbsOrigin", pos);
	pos[2] += 25.0;
	RemoveEntity(pinata);
	Cons_Particle(pos, PARTY_CONFETTI, 3.0);
	EmitGameSoundToAll(PARTY_HORN, SOUND_FROM_WORLD, SND_NOFLAGS, -1, pos);
	EmitSoundToAll(PINATA_BREAK_SOUND, SOUND_FROM_WORLD, SNDCHAN_AUTO, SNDLEVEL_NORMAL, SND_NOFLAGS, SNDVOL_NORMAL, SNDPITCH_NORMAL, -1, pos);
	// pieces pay nobody where play pays nothing (#4500): there it all goes to the user, like after a round
	bool spilled = !TitanNoPay_Is() && Pinata_Available() && TitanSupply_SpillChestLoot(pos);
	if (Cons_IsValid(breaker))
	{
		char name[TITAN_CHAT_NAME_BYTES];
		TitanChat_StyledName(breaker, name, sizeof(name));
		Titan_PrintPlainAll("%s broke the \x07E040A0Piñata\x01%s", name, spilled ? ": " ... PINATA_TOTAL ... " to grab!" : PINATA_UNSPILLED);
		LogMessage("Piñata: %L broke it (loot %s)", breaker, spilled ? "spilled" : "not spilled");
	}
	else
	{
		Titan_PrintPlainAll("The \x07E040A0Piñata\x01 burst by itself%s", spilled ? ": " ... PINATA_TOTAL ... " to grab!" : PINATA_UNSPILLED);
		LogMessage("Piñata: burst by itself after %.0f seconds (loot %s)", PINATA_LIFETIME, spilled ? "spilled" : "not spilled");
	}
}
