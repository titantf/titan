// pets_tf2: which animation a flying pet plays and how fast (titantf/titan#1606). The names in pets.cfg are
// checked against the models once per map: a wrong one is counted in the log and replaced by one the model has.
// Between its base animations (idle, moving, in the air) a pet plays a moment from "idle_extra" now and then
// while it rests, and "anim_kill" when its owner gets a kill. A one-off animation runs to its end before the
// next, only a moment gives way when the owner walks off, and nothing stays on a last frame: it plays again.
// A moment may be a part of an animation, "attack@0.10-0.62" is from 10% to 62% of it, or two in a row, "open+close".

#include <titan/hidden>

#define ANIM_MOMENTS    12     // most moments of one pet
#define ANIM_REST_MIN   6.0    // seconds of rest between two moments
#define ANIM_REST_MAX   14.0
#define ANIM_LOOP_MIN   3.0    // how long a moment that loops is played
#define ANIM_LOOP_MAX   6.0
#define ANIM_LONGEST    15.0   // no moment or one-off is longer
#define ANIM_STILL      0.3    // an animation that ends within this is a still pose: not played again
#define ANIM_KILL_EVERY 3.0

enum { ANIM_BASE, ANIM_MOMENT, ANIM_ONCE };

enum struct PetAnim
{
	char name[NAME_LEN];
	int kind;
	bool loops;
	bool still;     // a pose without movement
	bool jumped;    // the jump animation has run to its end in this jump
	float started;
	float until;    // a looping moment's end
	float cut;      // ends at this part of the animation, 0 = its end
	float rate;
	float next;     // the next moment
	char after[NAME_LEN]; // the second part of a moment of two, "" = none
	float nextKill;
}

PetAnim g_Anim[MAXPLAYERS + 1];

void Anim_Forget(int client)
{
	PetAnim fresh;
	fresh.rate = 1.0;
	fresh.next = GetGameTime() + GetRandomFloat(ANIM_REST_MIN, ANIM_REST_MAX);
	g_Anim[client] = fresh;
}

/** "name@from-to" into its parts; without a part from is 0 and to is 0 (the end). */
static void SplitMoment(const char[] moment, char[] name, int size, float &from, float &to)
{
	char parts[2][NAME_LEN], ends[2][16];
	from = 0.0;
	to = 0.0;
	int count = ExplodeString(moment, "@", parts, sizeof parts, sizeof parts[]);
	strcopy(name, size, parts[0]);
	if (count == 2 && ExplodeString(parts[1], "-", ends, sizeof ends, sizeof ends[]) == 2)
	{
		from = StringToFloat(ends[0]);
		to = StringToFloat(ends[1]);
	}
}

static void Play(int client, int pet, const char[] moment, int kind)
{
	char name[NAME_LEN], parts[2][NAME_LEN];
	float from, to, now = GetGameTime();
	int count = ExplodeString(moment, "+", parts, sizeof parts, sizeof parts[]);
	SplitMoment(parts[0], name, sizeof name, from, to);
	strcopy(g_Anim[client].after, NAME_LEN, count == 2 ? parts[1] : "");
	SetVariantString(name);
	AcceptEntityInput(pet, "SetAnimation"); // starts at the first frame, at the normal speed
	if (from > 0.0)
		SetEntPropFloat(pet, Prop_Send, "m_flCycle", from);
	strcopy(g_Anim[client].name, NAME_LEN, name);
	g_Anim[client].kind = kind;
	g_Anim[client].loops = GetEntProp(pet, Prop_Data, "m_bSequenceLoops") != 0;
	g_Anim[client].still = false;
	g_Anim[client].started = now;
	g_Anim[client].until = now + GetRandomFloat(ANIM_LOOP_MIN, ANIM_LOOP_MAX);
	g_Anim[client].cut = to;
	g_Anim[client].rate = 1.0;
}

/** The moment or one-off that plays has come to its end. */
static bool Ended(int client, int pet, float now)
{
	if (now > g_Anim[client].started + ANIM_LONGEST)
		return true;
	if (g_Anim[client].cut > 0.0 && GetEntPropFloat(pet, Prop_Send, "m_flCycle") >= g_Anim[client].cut)
		return true;
	return g_Anim[client].loops ? now >= g_Anim[client].until : GetEntProp(pet, Prop_Data, "m_bSequenceFinished") != 0;
}

/** After each move: the animation for what the pet does now, at the speed it moves. */
void Anim_Think(int client, int pet, int type, int state, float speed)
{
	float now = GetGameTime();
	bool landed = g_Anim[client].jumped && state != STATE_JUMPING;
	if (landed)
		g_Anim[client].jumped = false;
	int kind = g_Anim[client].kind;
	if (kind != ANIM_BASE)
	{
		// The jump for a long fall ("jump_fall") is over on the ground: the crocodile's dive is 6 seconds.
		bool ended = Ended(client, pet, now) || (landed && g_Pet[type].jumpFall > 0.0);
		if (!ended && (kind == ANIM_ONCE || state == STATE_IDLE))
			return;
		if (g_Anim[client].after[0] != '\0' && (kind == ANIM_ONCE || state == STATE_IDLE))
		{
			char second[NAME_LEN];
			strcopy(second, sizeof second, g_Anim[client].after);
			Play(client, pet, second, kind);
			return;
		}
		g_Anim[client].next = now + GetRandomFloat(ANIM_REST_MIN, ANIM_REST_MAX);
	}

	char base[NAME_LEN];
	if (state == STATE_IDLE)
		strcopy(base, sizeof base, g_Pet[type].animIdle);
	else if (state == STATE_JUMPING && !g_Anim[client].jumped)
		strcopy(base, sizeof base, g_Pet[type].animJump);
	else
		strcopy(base, sizeof base, g_Pet[type].animWalk);
	if (kind != ANIM_BASE || !StrEqual(base, g_Anim[client].name, false))
	{
		Play(client, pet, base, ANIM_BASE);
		if (state == STATE_JUMPING && !g_Anim[client].jumped && !g_Anim[client].loops)
		{
			g_Anim[client].kind = ANIM_ONCE;
			g_Anim[client].jumped = true; // then the moving animation until it lands
		}
	}
	else if (!g_Anim[client].loops && !g_Anim[client].still && GetEntProp(pet, Prop_Data, "m_bSequenceFinished") != 0)
	{
		if (now - g_Anim[client].started < ANIM_STILL)
			g_Anim[client].still = true;
		else
			Play(client, pet, base, ANIM_BASE);
	}

	if (state == STATE_IDLE && g_Pet[type].extras > 0 && now >= g_Anim[client].next)
	{
		char moments[ANIM_MOMENTS][NAME_LEN];
		int count = ExplodeString(g_Pet[type].extra, " ", moments, sizeof moments, sizeof moments[]);
		if (count > 0)
			Play(client, pet, moments[GetRandomInt(0, count - 1)], ANIM_MOMENT);
		return;
	}

	float rate = 1.0;
	if (state == STATE_WALKING && g_Pet[type].moveRate > 0.0)
	{
		rate = speed / g_Pet[type].moveRate;
		rate = rate < 0.5 ? 0.5 : (rate > 1.8 ? 1.8 : rate);
	}
	else if (state == STATE_IDLE && g_Pet[type].motion == MOTION_DRIVE && StrEqual(g_Pet[type].animIdle, g_Pet[type].animWalk, false))
		rate = 0.0; // a vehicle whose only animation is driving: its tracks stand still
	if (FloatAbs(rate - g_Anim[client].rate) > 0.05 || (rate == 1.0 && g_Anim[client].rate != 1.0))
	{
		g_Anim[client].rate = rate;
		SetEntPropFloat(pet, Prop_Send, "m_flPlaybackRate", rate);
	}
}

/** The player got a kill: their pet plays its "anim_kill". */
void Anim_Kill(int client)
{
	int type = PetType(client), pet = PetEntity(client);
	float now = GetGameTime();
	if (type == 0 || pet == -1 || g_Walk[client] || g_Pet[type].animKill[0] == '\0' || now < g_Anim[client].nextKill)
		return;
	if (g_Anim[client].kind == ANIM_ONCE || g_State[client] == STATE_JUMPING || Titan_IsHidden(client))
		return;
	g_Anim[client].nextKill = now + ANIM_KILL_EVERY;
	Play(client, pet, g_Pet[type].animKill, ANIM_ONCE);
}

/**
 * Checks every animation name in pets.cfg against its model with one short-lived entity, replaces a wrong one by
 * one the model has, and logs the number of pets with a wrong name. After the models are precached.
 */
void Anim_CheckAll()
{
	int probe = -1, checked = 0, wrong = 0, unread = 0;
	char list[512];
	for (int type = 1; type <= g_PetCount; type++)
	{
		if (g_Pet[type].missing)
			continue;
		PrecacheModel(g_Pet[type].model);
		if (probe == -1)
		{
			if (!PetRoom() || (probe = CreateEntityByName("prop_dynamic_override")) <= MaxClients)
			{
				LogMessage("[pets] animations: not checked, no free entity");
				return;
			}
			SetEntityModel(probe, g_Pet[type].model);
			DispatchKeyValue(probe, "solid", "0");
			DispatchSpawn(probe);
		}
		else
			SetEntityModel(probe, g_Pet[type].model);
		int result = CheckPet(probe, type);
		if (result < 0)
			unread++;
		else
			checked++;
		if (result > 0)
		{
			wrong++;
			if (strlen(list) < sizeof list - 8)
				Format(list, sizeof list, "%s%s%d", list, list[0] == '\0' ? ", pet " : " ", type);
		}
	}
	if (probe != -1)
		RemoveEntity(probe);
	LogMessage("[pets] animations: %d pets checked, %d with a wrong animation name%s", checked, wrong, list);
	if (unread > 0)
		LogMessage("[pets] animations: %d pets could not be checked, their names are used as they are", unread);
}

/** The number of wrong names of one pet, whose model `probe` has now; -1 when the script did not answer. */
static int CheckPet(int probe, int type)
{
	char names[4 + 2 * ANIM_MOMENTS][NAME_LEN], moments[ANIM_MOMENTS][NAME_LEN], parts[2][NAME_LEN];
	int first[ANIM_MOMENTS + 1]; // of each moment's names
	strcopy(names[0], NAME_LEN, g_Pet[type].animIdle);
	strcopy(names[1], NAME_LEN, g_Pet[type].animWalk);
	strcopy(names[2], NAME_LEN, g_Pet[type].animJump);
	float from, to;
	SplitMoment(g_Pet[type].animKill, names[3], NAME_LEN, from, to);
	int count = 4, extras = 0;
	if (g_Pet[type].extra[0] != '\0')
		extras = ExplodeString(g_Pet[type].extra, " ", moments, sizeof moments, sizeof moments[]);
	for (int i = 0; i < extras; i++)
	{
		first[i] = count;
		int two = ExplodeString(moments[i], "+", parts, sizeof parts, sizeof parts[]);
		for (int n = 0; n < two; n++)
			SplitMoment(parts[n], names[count++], NAME_LEN, from, to);
	}
	first[extras] = count;

	// The answer comes back in the entity's name: one number a name (-1 not there), then the model's first one.
	char code[2048], answer[512];
	strcopy(code, sizeof code, "local s=\"\";foreach(n in[");
	for (int i = 0; i < count; i++)
		Format(code, sizeof code, "%s%s\"%s\"", code, i == 0 ? "" : ",", names[i]);
	StrCat(code, sizeof code, "])s+=(n==\"\"?-1:self.LookupSequence(n))+\" \";self.KeyValueFromString(\"targetname\",s+self.GetSequenceName(0))");
	DispatchKeyValue(probe, "targetname", "");
	SetVariantString(code);
	AcceptEntityInput(probe, "RunScriptCode"); // runs now, in this frame
	GetEntPropString(probe, Prop_Data, "m_iName", answer, sizeof answer);
	char found[5 + 2 * ANIM_MOMENTS][NAME_LEN];
	if (ExplodeString(answer, " ", found, sizeof found, sizeof found[]) < count + 1)
		return -1;

	int wrong = 0;
	bool ok[4 + 2 * ANIM_MOMENTS];
	for (int i = 0; i < count; i++)
	{
		ok[i] = StringToInt(found[i]) >= 0;
		if (!ok[i] && names[i][0] != '\0')
			wrong++;
	}
	if (!ok[0])
		strcopy(g_Pet[type].animIdle, NAME_LEN, found[count]);
	if (!ok[1])
		strcopy(g_Pet[type].animWalk, NAME_LEN, g_Pet[type].animIdle);
	if (!ok[2])
		strcopy(g_Pet[type].animJump, NAME_LEN, g_Pet[type].animWalk);
	if (!ok[3])
		g_Pet[type].animKill[0] = '\0';
	g_Pet[type].extra[0] = '\0';
	g_Pet[type].extras = 0;
	for (int i = 0; i < extras; i++)
	{
		if (!ok[first[i]] || !ok[first[i + 1] - 1])
			continue;
		if (g_Pet[type].extras > 0)
			StrCat(g_Pet[type].extra, EXTRA_LEN, " ");
		StrCat(g_Pet[type].extra, EXTRA_LEN, moments[i]);
		g_Pet[type].extras++;
	}
	return wrong;
}
