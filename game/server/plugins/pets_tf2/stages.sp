// pets_tf2: the acts that run in stages (acts.sp): "pop" and "build", and the spot and the view an act gives its pet.

/**
 * Move_Think: the pet's own spot instead of the one beside its owner, and `rise` units up; false when it has none.
 * With a spot it is on its way all the time, also while its owner rests.
 */
bool Acts_Spot(int client, int type, const float owner[3], const float ownerVel[3], float spot[2], float &rise)
{
	rise = 0.0;
	if (g_Pet[type].acts & ACT_ROAM)
	{
		float now = GetGameTime();
		if (now >= g_Act[client].next || g_Act[client].until == 0.0)
		{
			g_Act[client].until = now;
			g_Act[client].next = now + GetRandomFloat(0.5, 1.4);
			float way = GetRandomFloat(0.0, 2.0 * FLOAT_PI), far = GetRandomFloat(35.0, 95.0);
			g_Act[client].spot[0] = far * Cosine(way);
			g_Act[client].spot[1] = far * Sine(way);
			g_Act[client].spot[2] = GetRandomFloat(-25.0, 25.0);
		}
		for (int i = 0; i < 2; i++)
			spot[i] = owner[i] + ownerVel[i] * MOVE_AHEAD + g_Act[client].spot[i];
		rise = g_Act[client].spot[2];
		return true;
	}
	if ((g_Pet[type].acts & ACT_POP) && (g_Act[client].stage == 1 || g_Act[client].stage == 2))
	{
		spot[0] = g_Act[client].spot[0];
		spot[1] = g_Act[client].spot[1];
		return true;
	}
	return false;
}

/** Move_Think: what a resting pet looks at instead of its owner, with its nose `tilt` degrees down; false = its owner. */
bool Acts_Face(int client, int type, const float pos[3], float &face, float &tilt)
{
	if (g_Pet[type].acts & ACT_LOOK)
	{
		float eyes[3];
		GetClientEyeAngles(client, eyes);
		face = eyes[1];
		if (g_Pet[type].height == HEIGHT_CUSTOM) // one that stands stays upright
			tilt = eyes[0] > 40.0 ? 40.0 : (eyes[0] < -40.0 ? -40.0 : eyes[0]);
		return true;
	}
	int toy = g_Pet[type].acts & ACT_BUILD ? Parts_Get(client, ACT_TOY) : -1;
	if (toy == -1)
		return false;
	float at[3];
	GetEntPropVector(toy, Prop_Data, "m_vecAbsOrigin", at);
	face = RadToDeg(ArcTangent2(at[1] - pos[1], at[0] - pos[0]));
	return true;
}

/** Sentry Buster: waits, runs up, spins, pops, stays away, and is back beside its owner. */
void Stages_Pop(int client, int pet, int type, int state, float now)
{
	switch (g_Act[client].stage)
	{
		case 0:
		{
			if (state != STATE_IDLE && g_Act[client].next < now + 5.0)
				g_Act[client].next = now + 5.0;
			if (now < g_Act[client].next)
				return;
			float owner[3], eyes[3], to[3];
			GetClientAbsOrigin(client, owner);
			GetClientEyeAngles(client, eyes);
			owner[2] += 30.0;
			to = owner;
			to[0] += 80.0 * Cosine(DegToRad(eyes[1]));
			to[1] += 80.0 * Sine(DegToRad(eyes[1]));
			if (!Acts_Clear(owner, to)) // a wall in front of the owner
			{
				g_Act[client].next = now + 10.0;
				return;
			}
			g_Act[client].spot = to;
			g_Act[client].stage = 1;
			g_Act[client].until = now + 3.0;
		}
		case 1:
		{
			if (now >= g_Act[client].next)
			{
				g_Act[client].next = now + 0.4;
				Acts_Sound(client, pet, ACT_TICK, 0.5);
			}
			float x = g_Move[client].pos[0] - g_Act[client].spot[0], y = g_Move[client].pos[1] - g_Act[client].spot[1];
			if (x * x + y * y > 200.0 && now < g_Act[client].until)
				return;
			g_Act[client].stage = 2;
			g_Act[client].until = now + 2.0;
			if (g_Pet[type].animAct[0] != '\0')
				Anim_Once(client, pet, g_Pet[type].animAct);
			Acts_Sound(client, pet, ACT_SPIN, 0.2, 130);
		}
		case 2:
		{
			if (now < g_Act[client].until)
				return;
			Acts_Puff(client, pet, ACT_BANG);
			Acts_Sound(client, pet, ACT_POP_SOUND, 0.15, 140);
			g_Act[client].gone = true;
			g_Act[client].stage = 3;
			g_Act[client].until = now + 2.5;
			Acts_Done(type);
		}
		default:
		{
			if (now < g_Act[client].until)
				return;
			g_Act[client].gone = false;
			g_Act[client].stage = 0;
			g_Act[client].next = now + GetRandomFloat(25.0, 45.0);
			Acts_Puff(client, pet, ACT_PUFF);
		}
	}
}

/** Robot Engineer: a toy goes up in front of it once its owner has rested a while, and it hits it with its wrench. */
void Stages_Build(int client, int pet, int type, int state, float now)
{
	int toy = Parts_Get(client, ACT_TOY);
	if (g_Act[client].stage == 0)
	{
		if (state != STATE_IDLE)
			g_Act[client].next = now + 4.0;
		char model[PLATFORM_MAX_PATH];
		if (now < g_Act[client].next || !Acts_Text("act", type, 0, model, sizeof model))
			return;
		toy = Parts_New(client, pet, type, model, "build", ACT_TOY, false);
		if (toy == -1)
		{
			g_Act[client].next = now + 30.0;
			return;
		}
		float pos[3], ang[3], way = DegToRad(g_Move[client].yaw);
		pos = g_Move[client].pos;
		pos[0] += 30.0 * Cosine(way);
		pos[1] += 30.0 * Sine(way);
		pos[2] -= Pet_Lift(client, type);
		ang[1] = g_Move[client].yaw + 180.0;
		TeleportEntity(toy, pos, ang, NULL_VECTOR);
		SetEntPropFloat(toy, Prop_Send, "m_flModelScale", 0.5 * g_Pet[type].modelScale * Pet_Size(client));
		SetEntProp(toy, Prop_Send, "m_nSkin", GetClientTeam(client) == view_as<int>(TFTeam_Red) ? 0 : 1);
		SetEntPropFloat(toy, Prop_Send, "m_flPlaybackRate", 2.5); // ten seconds long in the game
		g_Act[client].stage = 1;
		g_Act[client].until = now + 4.0;
		g_Act[client].next = now + 0.3;
		return;
	}
	float at[3];
	if (toy != -1)
		GetEntPropVector(toy, Prop_Data, "m_vecAbsOrigin", at);
	if (toy == -1 || state != STATE_IDLE || GetVectorDistance(at, g_Move[client].pos) > 70.0) // the owner goes on
	{
		if (toy != -1)
		{
			Acts_Puff(client, toy, ACT_PUFF);
			Parts_Remove(client, ACT_TOY);
		}
		g_Act[client].stage = 0;
		g_Act[client].next = now + 4.0;
		return;
	}
	if (g_Act[client].stage == 1 && now >= g_Act[client].until)
	{
		char model[PLATFORM_MAX_PATH];
		if (Acts_Text("done", type, 0, model, sizeof model))
		{
			PrecacheModel(model);
			SetEntityModel(toy, model);
			Parts_Anim(toy, "ref");
		}
		g_Act[client].stage = 2;
		g_Act[client].until = now + 8.0;
		Acts_Done(type);
	}
	if (now >= g_Act[client].next && (g_Act[client].stage == 1 || now < g_Act[client].until))
	{
		g_Act[client].next = now + (g_Act[client].stage == 1 ? 1.0 : 2.6);
		if (g_Pet[type].animAct[0] != '\0')
			Anim_Once(client, pet, g_Pet[type].animAct);
		Acts_Sound(client, toy, ACT_HIT, 0.15, 130);
	}
}
