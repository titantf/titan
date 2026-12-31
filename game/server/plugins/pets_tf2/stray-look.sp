// pets_tf2: how a stray pet looks (stray.sp, titantf/titan#3610): the pet, a small text over it for players near it, and
// its effect. It stands still, turned to the open side of its spot, and nothing touches it.
// - The text and the effect are extras: they need more free edicts than the pet, and go first (#909).
// - The game removes all three when a new round starts; the pet is then put back where it was (StrayLook_Keep).
// - A player with Low Performance Mode or without particle effects sees no effect. The pet itself is for everyone.

#define STRAY_LOOK 0.5 // seconds between two looks at it and at who is near

static int s_Pet = INVALID_ENT_REFERENCE;
static int s_Text = INVALID_ENT_REFERENCE;
static int s_Shine = INVALID_ENT_REFERENCE;
static float s_Feet[3];              // where its feet are, or its origin for a model without "feet"
static bool s_IsNear[MAXPLAYERS + 1];
static bool s_Told[MAXPLAYERS + 1];  // they read that it is hungry
static bool s_Eats;                  // its animation of eating plays
static float s_EatsUntil;
static float s_SoundAt;

/** OnPluginStart. */
void StrayLook_Init()
{
	CreateTimer(STRAY_LOOK, Timer_StrayLook, _, TIMER_REPEAT);
}

/** The entities are gone with the map. */
void StrayLook_Forget()
{
	s_Pet = INVALID_ENT_REFERENCE;
	s_Text = INVALID_ENT_REFERENCE;
	s_Shine = INVALID_ENT_REFERENCE;
	s_Eats = false;
	StrayLook_Untold();
}

/** The next one is another one: everyone near it reads about it again. */
void StrayLook_Untold()
{
	for (int i = 1; i <= MaxClients; i++)
		StrayLook_Reset(i);
}

void StrayLook_Reset(int client)
{
	s_IsNear[client] = false;
	s_Told[client] = false;
}

static int StrayLook_Entity(int ref)
{
	return ref == INVALID_ENT_REFERENCE ? -1 : EntRefToEntIndex(ref);
}

/** The direction with the most room, so it does not look at a wall. */
float StrayLook_Yaw(const float at[3])
{
	float eyes[3], angles[3], hit[3];
	eyes = at;
	eyes[2] += 30.0;
	float best = -1.0, yaw = 0.0, turn = GetRandomFloat(0.0, 45.0);
	for (int i = 0; i < 8; i++)
	{
		angles[1] = turn + float(i) * 45.0 - 180.0;
		TR_TraceRayFilter(eyes, angles, MASK_SOLID, RayType_Infinite, TitanSpots_TraceWorld);
		TR_GetEndPosition(hit);
		float room = GetVectorDistance(eyes, hit);
		if (room > 600.0)
			room = 600.0; // far enough: the first of these wins
		if (room > best)
		{
			best = room;
			yaw = angles[1];
		}
	}
	return yaw;
}

/** Puts it on its spot. False while the server is short of edicts. */
bool Stray_Put()
{
	int type = g_Stray.species;
	int pet = NewPet(type, "prop_dynamic_override", g_Stray.at);
	if (pet == -1)
		return false;
	s_Pet = EntIndexToEntRef(pet);
	s_Eats = false;
	s_SoundAt = GetGameTime() + GetRandomFloat(5.0, 20.0);
	DispatchKeyValue(pet, "targetname", "tf2_pet_stray");
	Parts_Skin(pet, type, g_Stray.skin);
	float scale = g_Stray.size * (g_Pet[type].modelScale > 0.0 ? g_Pet[type].modelScale : 1.0);
	if (g_Pet[type].lift < 0.0) // its origin is under the floor (LowOrigin in pet.sp, #1865)
	{
		char value[16];
		FormatEx(value, sizeof value, "%.3f 0", scale);
		SetVariantString(value);
		AcceptEntityInput(pet, "SetModelScale");
	}
	SetEntPropFloat(pet, Prop_Send, "m_flModelScale", scale);
	SetEntityRenderMode(pet, RENDER_TRANSADD);
	if (g_Stray.dyed && g_Pet[type].canBeColored)
		SetEntityRenderColor(pet, g_Stray.colour[0], g_Stray.colour[1], g_Stray.colour[2], 255);
	Motion_Poses(pet);

	float ang[3], pos[3], ahead[3], right[3], up[3];
	ang[1] = g_Stray.yaw - g_Pet[type].turn;
	s_Feet = g_Stray.at;
	if (g_Pet[type].height == HEIGHT_CUSTOM) // it flies, or comes down while it rests
		s_Feet[2] += g_Pet[type].heightRest >= 0.0 ? g_Pet[type].heightRest : float(g_Pet[type].heightCustom);
	s_Feet[2] += g_Pet[type].lift * g_Stray.size;
	pos = s_Feet;
	if (g_Pet[type].hasFeet) // as FeetTo (pet.sp)
	{
		GetAngleVectors(ang, ahead, right, up);
		for (int i = 0; i < 3; i++)
			pos[i] -= (ahead[i] * g_Pet[type].feet[0] - right[i] * g_Pet[type].feet[1] + up[i] * g_Pet[type].feet[2]) * scale;
	}
	TeleportEntity(pet, pos, ang, NULL_VECTOR);
	StrayLook_Play(pet, g_Pet[type].animIdle);
	StrayLook_Extras(pet);
	return true;
}

static void StrayLook_Play(int pet, const char[] anim)
{
	if (anim[0] == '\0')
		return;
	SetVariantString(anim);
	AcceptEntityInput(pet, "SetAnimation");
}

/** The text and the effect, while the server has room for them. */
static void StrayLook_Extras(int pet)
{
	bool text = StrayLook_Entity(s_Text) == -1;
	bool shine = StrayLook_Entity(s_Shine) == -1 && !Glow_Paused() && (g_Stray.unusual != UNUSUAL_NONE || g_Stray.effect[0] != '\0');
	if ((!text && !shine) || FreeEdicts() <= (g_MvM ? PET_RESERVE_MVM : PET_RESERVE) + 2 * ACT_ROOM)
		return;
	if (text)
		StrayLook_Text(pet);
	if (shine)
		StrayLook_Shine();
}

static void StrayLook_Text(int pet)
{
	char title[STRAY_TITLE], line[STRAY_TITLE + RARITY_LEN + 16];
	Stray_Title(title, sizeof title);
	if (g_Stray.name[0] != '\0')
		FormatEx(line, sizeof line, "%s, %s (press E)", title, g_Stray.rarity);
	else
		FormatEx(line, sizeof line, "%s %s (press E)", g_Stray.rarity, title);
	int rgb[3], colour[4] = { 255, 255, 255, 255 };
	Stray_Rgb(rgb);
	for (int step = 0; step < 8 && Title_Light(rgb[0], rgb[1], rgb[2]) < TITLE_LIGHT; step++)
	{
		for (int i = 0; i < 3; i++)
			rgb[i] = Title_Lighter(rgb[i]);
	}
	for (int i = 0; i < 3; i++)
		colour[i] = rgb[i];
	float top = Space_PetTop(g_Stray.species), pos[3];
	pos = s_Feet;
	pos[2] += Title_High(top, g_Stray.size);
	int text = Titan_CreateWorldTextAt(pos, line, Title_Text(top, g_Stray.size), colour);
	if (text == 0)
		return;
	UsedEdict();
	if (!StrayLook_Hook(text, s_Text))
		return;
	if (g_Pet[g_Stray.species].lift < 0.0) // its light comes from above the floor
		SetEntPropEnt(pet, Prop_Send, "m_hLightingOrigin", text);
}

static void StrayLook_Shine()
{
	bool unusual = g_Stray.unusual != UNUSUAL_NONE;
	if (unusual && Titan_PrecacheParticle(g_Stray.system) == INVALID_STRING_INDEX)
		return;
	float pos[3], lift = g_Pet[g_Stray.species].lift * g_Stray.size, high = EFFECT_LOW;
	if (unusual)
		high = Effect_High(Unusual_Height(Unusual_Offset(g_Stray.unusual, g_Stray.system),
			Space_PetTop(g_Stray.species) * g_Stray.size, 0.0), lift < 0.0 ? -lift : 0.0);
	pos = s_Feet;
	pos[2] += high;
	int shine = CreateEntityByName("info_particle_system");
	if (shine <= MaxClients)
	{
		NoRoom(FreeEdicts());
		return;
	}
	UsedEdict();
	TeleportEntity(shine, pos, NULL_VECTOR, NULL_VECTOR);
	DispatchKeyValue(shine, "targetname", "tf2particle");
	if (unusual)
		DispatchKeyValue(shine, "effect_name", g_Stray.system);
	else
		DispatchKeyValue(shine, "effect_name", g_Stray.effect);
	DispatchSpawn(shine);
	ActivateEntity(shine);
	AcceptEntityInput(shine, "start");
	StrayLook_Hook(shine, s_Shine);
}

/** Hook_StrayTransmit decides who is sent it. */
static bool StrayLook_Hook(int entity, int &ref)
{
	if (!Titan_EntSlot(entity))
	{
		RemoveEntity(entity);
		return false;
	}
	ref = EntIndexToEntRef(entity);
	SDKHook(entity, SDKHook_SetTransmit, Hook_StrayTransmit);
	Titan_LetHookDecide(entity);
	return true;
}

public Action Hook_StrayTransmit(int entity, int viewer)
{
	Titan_LetHookDecide(entity);
	if (viewer < 1 || viewer > MaxClients)
		return Plugin_Handled;
	if (entity == StrayLook_Entity(s_Text))
		return s_IsNear[viewer] ? Plugin_Continue : Plugin_Handled;
	return LowPerf_Is(viewer) || LowPerf_NoEffects(viewer) ? Plugin_Handled : Plugin_Continue;
}

/** Twice a second: who is near it, its animation and sounds, and its time. */
public Action Timer_StrayLook(Handle timer)
{
	if (g_Stray.id[0] == '\0')
		return Plugin_Continue;
	if (GetEngineTime() >= g_Stray.endAt)
	{
		Stray_TimeUp();
		return Plugin_Continue;
	}
	int pet = StrayLook_Entity(s_Pet);
	if (!g_Stray.placed || pet == -1)
		return Plugin_Continue;
	float feet[3];
	for (int i = 1; i <= MaxClients; i++)
	{
		s_IsNear[i] = false;
		if (!IsClientInGame(i) || IsFakeClient(i))
			continue;
		GetClientAbsOrigin(i, feet);
		s_IsNear[i] = GetVectorDistance(feet, g_Stray.at) <= STRAY_NEAR;
		if (s_IsNear[i] && !s_Told[i] && IsPlayerAlive(i) && GetClientTeam(i) >= 2)
		{
			s_Told[i] = true;
			StrayLook_Tell(i);
		}
	}
	StrayLook_Animate(pet);
	return Plugin_Continue;
}

/** The first time a player comes near it. */
static void StrayLook_Tell(int client)
{
	char called[STRAY_TITLE], colour[16];
	Stray_Called(called, sizeof called, true);
	Stray_Colour(colour, sizeof colour);
	PrintToChat(client, TITAN_TAG ... "%s (%s%s" ... COLOR_WHITE ... ") is hungry. Go to it and press E (the Medic call) to feed it.",
		called, colour, g_Stray.rarity);
}

static void StrayLook_Animate(int pet)
{
	int type = g_Stray.species;
	float now = GetGameTime();
	if (s_Eats ? now >= s_EatsUntil : GetEntProp(pet, Prop_Data, "m_bSequenceFinished") && !GetEntProp(pet, Prop_Data, "m_bSequenceLoops"))
	{
		s_Eats = false;
		StrayLook_Play(pet, g_Pet[type].animIdle);
	}
	if (now < s_SoundAt)
		return;
	s_SoundAt = now + GetRandomFloat(20.0, 60.0);
	char key[32], sound[PLATFORM_MAX_PATH];
	if (g_Pet[type].sounds == 0)
		return;
	FormatEx(key, sizeof key, "sound %d %d", type, GetRandomInt(1, g_Pet[type].sounds));
	if (g_Text.GetString(key, sound, sizeof sound) && sound[0] != '\0')
		EmitAmbientSound(sound, g_Stray.at, pet, _, _, 0.5, g_Pet[type].pitch);
}

/** It got a meal: it eats for a moment, when its model can. */
void StrayLook_Eat()
{
	int pet = StrayLook_Entity(s_Pet);
	if (pet == -1 || g_Pet[g_Stray.species].animEat[0] == '\0')
		return;
	char name[NAME_LEN];
	int end = SplitString(g_Pet[g_Stray.species].animEat, "@", name, sizeof name); // "eat@0.2-0.8": a part of it
	if (end == -1)
		strcopy(name, sizeof name, g_Pet[g_Stray.species].animEat);
	StrayLook_Play(pet, name);
	s_Eats = true;
	s_EatsUntil = GetGameTime() + 2.0;
}

/** Timer_Missing: away while edicts are low, and back on the same spot when there is room or a new round took it. */
void StrayLook_Keep()
{
	if (!g_Stray.placed)
		return;
	int pet = StrayLook_Entity(s_Pet);
	if (PetsMustGo())
	{
		if (pet != -1)
			NoRoom(FreeEdicts());
		StrayLook_Remove(false);
	}
	else if (pet != -1)
		StrayLook_Extras(pet);
	else
	{
		StrayLook_Remove(false); // the text and the effect may still be there
		Stray_Put();
	}
}

/** A new round is close, which takes every effect: its own ends before that (glow.sp). */
void StrayLook_Dim()
{
	int shine = StrayLook_Entity(s_Shine);
	if (shine > MaxClients)
		Titan_EndEffect(shine);
	s_Shine = INVALID_ENT_REFERENCE;
}

/** Takes it, its text and its effect off the map. */
void StrayLook_Remove(bool puff)
{
	int pet = StrayLook_Entity(s_Pet), text = StrayLook_Entity(s_Text), shine = StrayLook_Entity(s_Shine);
	if (pet > MaxClients)
	{
		if (puff)
			StrayLook_Puff();
		RemoveEntity(pet);
	}
	if (text > MaxClients)
		RemoveEntity(text);
	if (shine > MaxClients)
		Titan_EndEffect(shine);
	s_Pet = INVALID_ENT_REFERENCE;
	s_Text = INVALID_ENT_REFERENCE;
	s_Shine = INVALID_ENT_REFERENCE;
	s_Eats = false;
}

static void StrayLook_Puff()
{
	int viewers[MAXPLAYERS + 1], count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && !IsFakeClient(i) && !LowPerf_Is(i))
			viewers[count++] = i;
	}
	if (count > 0)
		ParticleTo("ExplosionCore_MidAir", g_Stray.at, viewers, count);
}
