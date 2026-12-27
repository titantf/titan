// pets_tf2: pets that do things (titantf/titan#1605). A flying pet can have parts (other models on its bones, such
// as a tank's tracks), a model for when its owner is hurt, and "acts" in pets.cfg, words for what it does:
//   pop     runs in front of its resting owner, ticks, spins and pops, then comes back (Sentry Buster)
//   roam    buzzes around its owner instead of staying beside them (Manhack)
//   spikes  wears "model_near" while an enemy its owner can see is close (Rollermine)
//   look    looks where its owner looks while it rests (City Scanner)
//   flash   a camera flash when its owner gets a kill (City Scanner)
//   mini    its owner's class, cosmetics and melee weapon, and plays their taunts (Mini-Me)
//   build   puts down a toy ("model_act", then "model_done") next to its resting owner and hits it (Robot Engineer)
//   kick    players who run into it kick it away; it rolls, bounces off walls and comes back (PASS Time ball)
// The rest is in parts.sp, stages.sp (pop, build), near.sp (spikes, kick) and minime.sp.
// It is all show: no damage, nothing solid, nothing robots or sentries see, and nothing an owner could not see
// themselves (a hidden Spy moves no ball and brings out no spikes). A pet with acts or parts always flies, so it
// does the same with and without CBaseNPC. Everything runs in the pet's own turn (move.sp, every third tick) and
// not while it is hidden. Parts need more free edicts than a pet and go before the pets do (room.sp).

#define ACT_TOY          (ACT_PARTS - 1) // the last entity is the toy of "build", the others are parts
#define ACT_ROOM         100    // a part leaves this many more free edicts than a pet
#define ACT_CHECK        0.3    // seconds between two looks at the owner's health or at enemies
#define ACT_NEAR         400.0  // spikes come out this close to an enemy
#define ACT_NEAR_OUT     520.0  // and go in this far away
#define ACT_KICK_REACH   40.0
#define ACT_KICK_PACE    100.0  // a slower player only walks past the ball
#define ACT_KICK_LONGEST 6.0    // seconds a kicked ball rolls at most
#define ACT_KICK_FAR     700.0  // and this far from its owner
#define ACT_MINI_EVERY   2.0    // seconds between two looks at what the owner wears
#define ACT_MINI_MODELS  200    // most cosmetic models one map loads for Mini-Me pets
#define ACT_TICK         "weapons/grenade/tick1.wav"
#define ACT_SPIN         "mvm/sentrybuster/mvm_sentrybuster_spin.wav"
#define ACT_POP_SOUND    "mvm/sentrybuster/mvm_sentrybuster_explode.wav"
#define ACT_OUT          "npc/roller/mine/rmine_blades_out1.wav"
#define ACT_IN           "npc/roller/mine/rmine_blades_in1.wav"
#define ACT_PHOTO        "npc/scanner/scanner_photo1.wav"
#define ACT_HIT          "weapons/wrench_hit_build_success1.wav"
#define ACT_SMACK        "passtime/ball_smack.wav"
#define ACT_BOUNCE       "passtime/ball_dropped.wav"
#define ACT_FLASH_SPRITE "sprites/light_glow03.vmt"
#define ACT_PUFF         "ExplosionCore_sapperdestroyed"
#define ACT_BANG         "ExplosionCore_MidAir"
// EF_BONEMERGE alone. EF_BONEMERGE_FASTCULL (0x80) puts a part in the middle of the pet instead of at its origin, and a
// part that shares no bone with the pet is drawn there: the Rome tank's wheels hung above it, in its owner's view (#2078).
#define EF_MERGE         0x01

char g_ActWord[ACT_COUNT][] = { "pop", "roam", "spikes", "look", "flash", "mini", "build", "kick" };

enum struct PetAct
{
	int part[ACT_PARTS];    // entity references, 0 = none
	bool shown[ACT_PARTS];
	bool joined[ACT_PARTS]; // plays the pet's animation along with it
	float rate[ACT_PARTS];
	int stage;      // of pop and build
	float next;     // the next act, tick or change of direction
	float until;    // the end of this stage
	float check;    // the next look at the owner or at enemies
	float spot[3];  // where a popping pet goes; the way off its owner of a roaming one
	int hurt;       // the damage model it wears, 0 = its own
	bool spikes;
	bool gone;      // it has popped and is not back yet
	bool loose;     // a kicked ball, rolling by itself
	int outfit;     // of its owner's cosmetics, to see a change
	bool looped;    // the taunt goes round until the owner stops
	char taunt[NAME_LEN];
}

PetAct g_Act[MAXPLAYERS + 1];
static int g_FlashSprite;
int g_MiniModels; // loaded on this map
int g_SeenTick;   // where the players are, read once a tick for all balls and mines
static bool g_DoneLogged;

/** pets.cfg "acts": the words as bits; `wrong` counts the ones there is no act for. */
int Acts_Words(const char[] text, int &wrong)
{
	char words[ACT_COUNT][16];
	int acts = 0, count = text[0] == '\0' ? 0 : ExplodeString(text, " ", words, sizeof words, sizeof words[]);
	for (int n = 0; n < count; n++)
	{
		int bit = 0;
		for (int i = 0; i < ACT_COUNT; i++)
		{
			if (StrEqual(words[n], g_ActWord[i], false))
				bit = 1 << i;
		}
		if (bit == 0)
			wrong++;
		acts |= bit;
	}
	return acts;
}

/** One of the texts of a pet in g_Text ("part 93 1"). */
bool Acts_Text(const char[] what, int type, int n, char[] text, int size)
{
	char key[32];
	FormatEx(key, sizeof key, "%s %d %d", what, type, n);
	return g_Text.GetString(key, text, size);
}

/** OnMapStart, after the pets are read: every model and sound the acts use. */
void Acts_MapStart()
{
	g_MiniModels = 0;
	g_SeenTick = 0;
	g_DoneLogged = false;
	g_FlashSprite = PrecacheModel(ACT_FLASH_SPRITE);
	char sounds[][] = { ACT_TICK, ACT_SPIN, ACT_POP_SOUND, ACT_OUT, ACT_IN, ACT_PHOTO, ACT_HIT, ACT_SMACK, ACT_BOUNCE };
	for (int i = 0; i < sizeof sounds; i++)
		PrecacheSound(sounds[i]);
	char model[PLATFORM_MAX_PATH];
	char other[][] = { "near", "act", "done" };
	int pets = 0, parts = 0;
	for (int type = 1; type <= g_PetCount; type++)
	{
		if (g_Pet[type].missing || !Acts_Flies(type))
			continue;
		pets++;
		for (int n = 1; n <= g_Pet[type].parts; n++)
		{
			if (Acts_Text("part", type, n, model, sizeof model))
				PrecacheModel(model);
			parts++;
		}
		for (int n = 1; n <= g_Pet[type].hurts; n++)
		{
			if (Acts_Text("hurt", type, n, model, sizeof model))
				PrecacheModel(model);
		}
		for (int i = 0; i < sizeof other; i++)
		{
			if (Acts_Text(other[i], type, 0, model, sizeof model))
				PrecacheModel(model);
		}
	}
	LogMessage("[pets] acts: %d pets that do things, %d parts, %d of their models or words missing", pets, parts, g_ActsWrong);
}

/** This pet does things only the flying prop can: it never walks as an NPC (walk.sp). */
bool Acts_Flies(int type)
{
	return g_Pet[type].acts != 0 || g_Pet[type].parts > 0 || g_Pet[type].hurts > 0;
}

/** A new flying pet, after Move_Start and PetLook. */
void Acts_Start(int client, int pet, int type)
{
	float now = GetGameTime();
	int acts = Copy_Acts(client, type);
	g_Act[client].check = now + (acts & ACT_MINI ? 0.8 : ACT_CHECK); // the owner's cosmetics come just after a spawn
	g_Act[client].next = now + GetRandomFloat(12.0, 20.0);
	if (acts & ACT_MINI)
	{
		char model[PLATFORM_MAX_PATH];
		int who = Copy_Who(client);
		if (who != 0)
			GetClientModel(who, model, sizeof model);
		if (StrContains(model, "models/player/") == 0)
			Acts_Wear(client, pet, model);
		SetEntProp(pet, Prop_Send, "m_nSkin", Copy_Team(client) == view_as<int>(TFTeam_Red) ? 0 : 1);
	}
	Parts_Add(client, pet, type);
}

/** It has popped: nobody sees it until it comes back. */
bool Acts_Gone(int client)
{
	return g_Act[client].gone;
}

void Acts_Forget(int client)
{
	PetAct fresh;
	g_Act[client] = fresh;
}

/** Another model on the pet itself; its poses and animation start again. */
void Acts_Wear(int client, int pet, const char[] model)
{
	PrecacheModel(model);
	SetEntityModel(pet, model);
	Motion_Poses(pet);
	Anim_Again(client);
	Hats_Move(client, pet); // its head may be another attachment
}

void Acts_Sound(int client, int entity, const char[] sound, float volume, int pitch = SNDPITCH_NORMAL)
{
	float pos[3];
	GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", pos);
	PetSound(client, sound, pos, entity, volume, pitch);
}

/** After each move of a pet that is seen. */
void Acts_Think(int client, int pet, int type, int state, float speed)
{
	if (g_Pet[type].parts > 0)
		Parts_Think(client, type, state, speed);
	int acts = Copy_Acts(client, type);
	float now = GetGameTime();
	if (now >= g_Act[client].check)
	{
		g_Act[client].check = now + (acts & ACT_MINI ? ACT_MINI_EVERY : ACT_CHECK);
		if (g_Pet[type].hurts > 0)
			Hurt(client, pet, type);
		if (acts & ACT_SPIKES)
			Near_Spikes(client, pet, type);
		if (acts & ACT_MINI)
			Mini_Dress(client, pet, type);
	}
	if (acts & ACT_POP)
		Stages_Pop(client, pet, type, state, now);
	if (acts & ACT_BUILD)
		Stages_Build(client, pet, type, state, now);
	if (acts & ACT_MINI)
		Mini_Taunt(client, pet);
}

/** The model for how much health the owner has left, in equal steps as the real tank has. */
static void Hurt(int client, int pet, int type)
{
	int manager = GetPlayerResourceEntity(), who = Copy_Who(client);
	int most = manager == -1 || who == 0 ? 0 : GetEntProp(manager, Prop_Send, "m_iMaxHealth", _, who);
	if (most < 1)
		return;
	int steps = g_Pet[type].hurts + 1;
	int hurt = steps - RoundToCeil(float(GetClientHealth(who)) / float(most) * float(steps));
	hurt = hurt < 0 ? 0 : (hurt > g_Pet[type].hurts ? g_Pet[type].hurts : hurt);
	if (hurt == g_Act[client].hurt)
		return;
	char model[PLATFORM_MAX_PATH];
	if (hurt == 0)
		strcopy(model, sizeof model, g_Pet[type].model);
	else if (!Acts_Text("hurt", type, hurt, model, sizeof model))
		return;
	g_Act[client].hurt = hurt;
	Acts_Wear(client, pet, model);
}

/** No part of the map is between the two points. */
bool Acts_Clear(const float from[3], const float to[3])
{
	Handle trace = TR_TraceRayFilterEx(from, to, MASK_SOLID_BRUSHONLY, RayType_EndPoint, OnlyWorld);
	bool clear = !TR_DidHit(trace);
	delete trace;
	return clear;
}

void Acts_Puff(int client, int entity, const char[] effect)
{
	float pos[3];
	GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", pos);
	pos[2] += 15.0;
	ParticleAt(effect, pos, client);
}

/** One line per map: a pet has done its act to the end on this server. */
void Acts_Done(int type)
{
	if (g_DoneLogged)
		return;
	g_DoneLogged = true;
	LogMessage("[pets] acts: pet %d (%s) did its act, %d edicts free (once per map)", type, g_Pet[type].name, FreeEdicts());
}

/** The owner got a kill and the pet plays its "anim_kill": the scanner takes a photo. */
void Acts_Kill(int client)
{
	int type = PetType(client), pet = PetEntity(client);
	if (type == 0 || pet == -1 || !(g_Pet[type].acts & ACT_FLASH))
		return;
	float pos[3], ang[3], ahead[3];
	GetEntPropVector(pet, Prop_Data, "m_vecOrigin", pos);
	GetEntPropVector(pet, Prop_Data, "m_angRotation", ang);
	GetAngleVectors(ang, ahead, NULL_VECTOR, NULL_VECTOR);
	ScaleVector(ahead, 12.0);
	AddVectors(pos, ahead, pos);
	Acts_Sound(client, pet, ACT_PHOTO, 0.35);
	if (g_FlashSprite <= 0)
		return;
	TE_SetupGlowSprite(pos, g_FlashSprite, 0.2, 0.7, 200);
	int viewers[MAXPLAYERS + 1];
	int count = Pet_Viewers(client, viewers);
	TE_Send(viewers, count);
}
