// pets_tf2: the acts that players near the pet bring out (acts.sp): "spikes" and "kick".

static bool g_Seen[MAXPLAYERS + 1];
static float g_SeenPos[MAXPLAYERS + 1][3];
static float g_SeenVel[MAXPLAYERS + 1][3];

/** Where every player is who may move a ball or bring out spikes: alive, and not hidden. */
static void SeePlayers()
{
	int tick = GetGameTickCount();
	if (tick == g_SeenTick)
		return;
	g_SeenTick = tick;
	for (int i = 1; i <= MaxClients; i++)
	{
		g_Seen[i] = IsClientInGame(i) && IsPlayerAlive(i) && GetClientTeam(i) >= 2 && !Titan_IsHidden(i);
		if (!g_Seen[i])
			continue;
		GetClientAbsOrigin(i, g_SeenPos[i]);
		GetEntPropVector(i, Prop_Data, "m_vecAbsVelocity", g_SeenVel[i]);
	}
}

void Near_Spikes(int client, int pet, int type)
{
	bool near = EnemyNear(client, g_Act[client].spikes ? ACT_NEAR_OUT : ACT_NEAR);
	char model[PLATFORM_MAX_PATH];
	if (near == g_Act[client].spikes || !Acts_Text("near", type, 0, model, sizeof model))
		return;
	g_Act[client].spikes = near;
	Acts_Wear(client, pet, near ? model : g_Pet[type].model);
	Acts_Sound(client, pet, near ? ACT_OUT : ACT_IN, 0.25);
}

/** An enemy this near whom the owner can see: in front of them with no wall between, so the pet tells them nothing new. */
static bool EnemyNear(int client, float reach)
{
	SeePlayers();
	int team = GetClientTeam(client);
	float eyes[3], look[3], ahead[3], to[3], way[3];
	GetClientEyePosition(client, eyes);
	GetClientEyeAngles(client, look);
	GetAngleVectors(look, ahead, NULL_VECTOR, NULL_VECTOR);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!g_Seen[i] || i == client || GetClientTeam(i) == team)
			continue;
		to = g_SeenPos[i];
		to[2] += 50.0;
		MakeVectorFromPoints(eyes, to, way);
		if (NormalizeVector(way, way) > reach || GetVectorDotProduct(way, ahead) < 0.5)
			continue;
		if (Acts_Clear(eyes, to))
			return true;
	}
	return false;
}

/**
 * Move_Think: a player who runs into the ball kicks it, and a kicked ball rolls on by itself with `move.ground` the
 * floor under it. False while it follows its owner.
 */
bool Acts_Loose(int client, int type, PetMove move, const float owner[3], float step)
{
	if (!(Copy_Acts(client, type) & ACT_KICK))
		return false;
	float now = GetGameTime(), lift = Pet_Lift(client, type), radius = lift > 4.0 ? lift : 4.0;
	if (now >= g_Act[client].next || g_Act[client].until == 0.0)
	{
		SeePlayers();
		for (int i = 1; i <= MaxClients; i++)
		{
			if (!g_Seen[i])
				continue;
			float x = move.pos[0] - g_SeenPos[i][0], y = move.pos[1] - g_SeenPos[i][1];
			float far = SquareRoot(x * x + y * y);
			if (far > ACT_KICK_REACH || far < 0.1 || FloatAbs(move.pos[2] - radius - g_SeenPos[i][2]) > 45.0)
				continue;
			float runX = g_SeenVel[i][0], runY = g_SeenVel[i][1];
			float pace = SquareRoot(runX * runX + runY * runY);
			if (pace < ACT_KICK_PACE || x * runX + y * runY < 0.5 * far * pace) // not towards the ball
				continue;
			float power = pace * 1.7;
			power = power > 800.0 ? 800.0 : power;
			move.vel[0] = power * 0.5 * (runX / pace + x / far); // between the player's way and away from them
			move.vel[1] = power * 0.5 * (runY / pace + y / far);
			g_Act[client].loose = true;
			g_Act[client].next = now + 0.4;
			g_Act[client].until = now + ACT_KICK_LONGEST;
			int pet = PetEntity(client);
			if (pet != -1)
				Acts_Sound(client, pet, ACT_SMACK, 0.3);
			Acts_Done(type);
			break;
		}
	}
	if (!g_Act[client].loose)
		return false;

	float slow = Exponential(-0.7 * step);
	move.vel[0] *= slow;
	move.vel[1] *= slow;
	float speed = SquareRoot(move.vel[0] * move.vel[0] + move.vel[1] * move.vel[1]);
	if (speed < 25.0 || now >= g_Act[client].until || GetVectorDistance(owner, move.pos) > ACT_KICK_FAR)
	{
		g_Act[client].loose = false;
		return false;
	}
	float to[3], normal[3];
	to = move.pos;
	to[0] += move.vel[0] / speed * (speed * step + radius);
	to[1] += move.vel[1] / speed * (speed * step + radius);
	Handle trace = TR_TraceRayFilterEx(move.pos, to, MASK_PLAYERSOLID_BRUSHONLY, RayType_EndPoint, OnlyWorld);
	bool hit = TR_DidHit(trace), stuck = TR_StartSolid(trace);
	TR_GetPlaneNormal(trace, normal);
	delete trace;
	if (stuck)
	{
		g_Act[client].loose = false;
		return false;
	}
	if (hit && FloatAbs(normal[2]) < 0.7) // a wall, not a ramp
	{
		float into = move.vel[0] * normal[0] + move.vel[1] * normal[1];
		if (into < 0.0)
		{
			move.vel[0] = 0.65 * (move.vel[0] - 2.0 * into * normal[0]);
			move.vel[1] = 0.65 * (move.vel[1] - 2.0 * into * normal[1]);
			int pet = PetEntity(client);
			if (pet != -1 && into < -120.0)
				Acts_Sound(client, pet, ACT_BOUNCE, 0.2);
		}
	}
	move.pos[0] += move.vel[0] * step;
	move.pos[1] += move.vel[1] * step;

	float from[3], floor[3];
	from = move.pos;
	from[2] += 18.0;
	floor = from;
	floor[2] -= 600.0;
	trace = TR_TraceRayFilterEx(from, floor, MASK_PLAYERSOLID_BRUSHONLY, RayType_EndPoint, OnlyWorld);
	hit = TR_DidHit(trace) && !TR_StartSolid(trace);
	TR_GetEndPosition(floor, trace);
	delete trace;
	if (hit)
		move.ground = floor[2];
	else
		g_Act[client].loose = false; // over a pit or in a wall: back to its owner
	return g_Act[client].loose;
}
