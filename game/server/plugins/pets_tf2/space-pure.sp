// pets_tf2: how much room a pet keeps from its owner (titantf/titan#1861). Only numbers in here, no game calls:
// scripts/game/pets-space.test.ts runs this file as it is, with owners who stand, walk, turn and run into their pet.
// A pet's "reach" is how far its model goes from its middle in any direction, so it can turn on the spot.

#define SPACE_OWNER     24.0    // half the width of a player of normal size
#define SPACE_CORNER    1.4143  // to a corner of the player's box, which never turns
#define SPACE_TOUCH     3.0     // a pet is never nearer than this
#define SPACE_GAP       8.0     // and rests at least this far away
#define SPACE_NORMAL    67.0    // how far the spot of MOVE_SIDE and MOVE_BEHIND is: a pet that fits there stays there
#define SPACE_ROUND     1.0     // the most a pet goes round its owner in one go, radians
#define SPACE_ROOM_FOR  0.3     // seconds between two looks at the walls beside the owner
#define SPACE_ROOM_BACK 1.0     // a big pet stays right behind its owner this long after the last wall
#define SPACE_ROOM_AT   40.0    // an owner who stands and is this far from where they stood was moved (a teleporter)
#define SPACE_ASIDE     16.0    // a walking pet that steps aside goes this much further than it must
#define WALK_REST       80.0    // a walking pet stops this far from its owner, a big one further away
#define WALK_START      140.0   // and walks again when they are this far, times its mood
#define WALK_THERE      6.0     // this close to where it stops: it is there
#define WALK_KEEPS      0.15    // seconds of its owner's speed that it stays further behind, to slow down with them
#define WALK_SLOWS      700.0   // units a second that it gets slower in a second
#define WALK_LEAVES     40.0    // an owner slower than this does not go away
#define WALK_SLOW       80.0    // it only stops when it is slower than this
#define WALK_BENDS      16.0    // its path is longer than the line by this and the next: only bends, no way round
#define WALK_BENDS_FAR  0.15    // times how far away its owner is
#define MOVE_SIDE       60.0    // the spot: this far beside the owner's way
#define MOVE_BEHIND     30.0    // and this far behind them
#define MOVE_AHEAD      0.15    // seconds of the owner's speed the spot is ahead, so the pet keeps up
#define MOVE_START      72.0    // a resting pet starts when the spot is this far away
#define MOVE_START_FAR  120.0   // or its owner is
#define MOVE_STOP       8.0     // and stops this close to the spot
#define MOVE_FAR        1024.0  // further than this: next to the owner again
#define MOVE_SMOOTH     0.35    // seconds the pet takes to catch up

stock float Space_Length(float x, float y)
{
	return SquareRoot(x * x + y * y);
}

/** How far a model goes from its middle, from the box around it (already at the pet's scale). */
stock float Space_Reach(float minX, float minY, float maxX, float maxY)
{
	float x = FloatAbs(minX) > FloatAbs(maxX) ? FloatAbs(minX) : FloatAbs(maxX);
	float y = FloatAbs(minY) > FloatAbs(maxY) ? FloatAbs(minY) : FloatAbs(maxY);
	return Space_Length(x, y);
}

/** The nearest the middle of a pet may come to the middle of its owner, whose model has this scale. */
stock float Space_Least(float reach, float ownerScale)
{
	return reach + SPACE_OWNER * SPACE_CORNER * (ownerScale > 0.0 ? ownerScale : 1.0) + SPACE_TOUCH;
}

/** How much further away than normal the pet rests: 1 for every pet that fits in the normal place. */
stock float Space_Grow(float least)
{
	float grow = (least + SPACE_GAP - SPACE_TOUCH) / SPACE_NORMAL;
	return grow > 1.0 ? grow : 1.0;
}

/** How much more a pet may lag behind before it starts, and be off when it stops: less than its distance grows. */
stock float Space_Slack(float grow)
{
	return SquareRoot(grow);
}

stock float Space_Start(float grow)
{
	return MOVE_START * Space_Slack(grow);
}

stock float Space_StartFar(float grow)
{
	return SPACE_NORMAL * grow + (MOVE_START_FAR - SPACE_NORMAL) * Space_Slack(grow);
}

stock float Space_Stop(float grow)
{
	return MOVE_STOP * Space_Slack(grow);
}

/** Further away than this: put next to the owner. */
stock float Space_Far(float grow)
{
	return MOVE_FAR + SPACE_NORMAL * (grow - 1.0);
}

/** The spot of a pet: beside its owner and a bit behind, or right behind them (`behind` units, above 0) in a narrow place. */
stock void Space_Spot(const float owner[3], const float ownerVel[3], const float ahead[2], float side, float grow, float behind, float spot[2])
{
	float beside = behind > 0.0 ? 0.0 : side * MOVE_SIDE * grow;
	float back = behind > 0.0 ? behind : MOVE_BEHIND * grow;
	spot[0] = owner[0] + ahead[1] * beside - ahead[0] * back + ownerVel[0] * MOVE_AHEAD;
	spot[1] = owner[1] - ahead[0] * beside - ahead[1] * back + ownerVel[1] * MOVE_AHEAD;
}

/**
 * When a big pet looks at the walls beside its owner: at `next` while they walk, and once when they come to a stand or
 * are moved to another place (`stood` is false). Then it keeps that place: another one a moment later is a second start (#5447).
 */
stock bool Space_Look(float ownerSpeed, float now, float next, bool stood)
{
	return ownerSpeed > WALK_LEAVES ? now >= next : !stood;
}

/**
 * A big pet behind its owner in a narrow place goes back beside them: a while after the last wall (`from`), and only while
 * they walk. For one who stands it would come to rest behind them and start again to get beside them (#2023, #5447).
 */
stock bool Space_Beside(float ownerSpeed, float now, float from)
{
	return ownerSpeed > WALK_LEAVES && now >= from;
}

/** A critically damped spring to `spot`: a straight line with a soft start and stop, never past it. */
stock void Space_Follow(float pos[3], float vel[3], const float spot[2], float top, float step)
{
	float omega = 2.0 / MOVE_SMOOTH;
	float x = omega * step;
	float decay = 1.0 / (1.0 + x + 0.48 * x * x + 0.235 * x * x * x);
	float length = Space_Length(pos[0] - spot[0], pos[1] - spot[1]);
	float most = top * MOVE_SMOOTH;
	float cut = length > most ? most / length : 1.0;
	for (int i = 0; i < 2; i++)
	{
		float full = pos[i] - spot[i];
		float near = full * cut;
		float temp = (vel[i] + omega * near) * step;
		vel[i] = (vel[i] - omega * temp) * decay;
		pos[i] = spot[i] + (full - near) + (near + temp) * decay;
	}
}

/** The angle from the way (fromX, fromY) to the way (toX, toY), the short way round, in radians. */
stock float Space_Angle(float fromX, float fromY, float toX, float toY)
{
	return ArcTangent2(fromX * toY - fromY * toX, fromX * toX + fromY * toY);
}

/**
 * One step of a flying pet to its spot, never through its owner: when they are in the way it goes round them, and
 * when they walk into it, it is pushed aside. `least` is from Space_Least; `side` is where it goes when both are as far.
 */
stock void Space_Move(float pos[3], float vel[3], const float owner[3], const float ownerVel[3], const float spot[2], float least, float side, float top, float step)
{
	float next[2];
	next[0] = owner[0] + ownerVel[0] * step; // where the owner is when the pet has made this step
	next[1] = owner[1] + ownerVel[1] * step;
	float toX = spot[0] - next[0], toY = spot[1] - next[1];
	float to = Space_Length(toX, toY);
	float fromX = pos[0] - next[0], fromY = pos[1] - next[1];
	float from = Space_Length(fromX, fromY);
	float goal[2];
	goal[0] = spot[0];
	goal[1] = spot[1];
	if (to < least && to > 0.1) // the spot itself is too near
	{
		goal[0] = next[0] + toX / to * least;
		goal[1] = next[1] + toY / to * least;
	}
	if (from > 0.1 && to > 0.1)
	{
		float turn = Space_Angle(fromX, fromY, toX, toY);
		float wayX = goal[0] - pos[0], wayY = goal[1] - pos[1];
		float way = Space_Length(wayX, wayY);
		float along = way > 0.1 ? -(fromX * wayX + fromY * wayY) / way : 0.0; // to where the line passes nearest
		float past = way > 0.1 ? FloatAbs(fromX * wayY - fromY * wayX) / way : from;
		if (along > 0.0 && along < way && past < least * 0.98) // the owner is in between: round them
		{
			if (FloatAbs(turn) > 3.0)
				turn = side < 0.0 ? 3.0 : -3.0;
			float part = turn > SPACE_ROUND ? SPACE_ROUND : (turn < -SPACE_ROUND ? -SPACE_ROUND : turn);
			float ring = from > least * 1.1 ? from : least * 1.1;
			float cosine = Cosine(part), sine = Sine(part);
			goal[0] = next[0] + (fromX * cosine - fromY * sine) / from * ring;
			goal[1] = next[1] + (fromX * sine + fromY * cosine) / from * ring;
		}
	}
	Space_Follow(pos, vel, goal, top, step);

	fromX = pos[0] - next[0];
	fromY = pos[1] - next[1];
	from = Space_Length(fromX, fromY);
	if (from >= least)
		return;
	if (from < 0.1) // right on top of them: to the spot's side
	{
		fromX = to > 0.1 ? toX / to : 1.0;
		fromY = to > 0.1 ? toY / to : 0.0;
		from = 1.0;
	}
	fromX /= from;
	fromY /= from;
	pos[0] = next[0] + fromX * least;
	pos[1] = next[1] + fromY * least;
	float into = (vel[0] - ownerVel[0]) * fromX + (vel[1] - ownerVel[1]) * fromY;
	if (into < 0.0) // on along the edge, at the owner's pace away from them
	{
		vel[0] -= into * fromX;
		vel[1] -= into * fromY;
	}
}

/**
 * A walking pet that must make room: its owner is too near, or about to walk into it. Then `goal` is a place to walk
 * to, away from them and out of their way. Once it goes it goes on a bit further, so it does not start again at once.
 */
stock bool Space_Aside(const float pos[3], const float owner[3], const float ownerVel[3], float least, bool going, float side, float goal[3])
{
	float fromX = pos[0] - owner[0], fromY = pos[1] - owner[1];
	float from = Space_Length(fromX, fromY), speed = Space_Length(ownerVel[0], ownerVel[1]);
	float outX = from > 0.1 ? fromX / from : 1.0, outY = from > 0.1 ? fromY / from : 0.0;
	float awayX = outX, awayY = outY;
	float edge = going ? least + SPACE_ASIDE : least, room = from;
	bool comes = false;
	if (speed > 40.0)
	{
		float aheadX = ownerVel[0] / speed, aheadY = ownerVel[1] / speed;
		float beside = fromX * aheadY - fromY * aheadX; // to the right of the owner's way
		if (FloatAbs(beside) < edge && fromX * aheadX + fromY * aheadY > 0.0 && from < edge + speed * 0.35)
		{
			comes = true;
			room = FloatAbs(beside);
			float way = room < 2.0 ? side : beside;
			awayX = (way < 0.0 ? -aheadY : aheadY) + outX * 0.5;
			awayY = (way < 0.0 ? aheadX : -aheadX) + outY * 0.5;
		}
	}
	if (!comes && from >= edge)
		return false;
	float left = least + SPACE_ASIDE + 2.0 - room;
	goal[0] = pos[0] + awayX * left;
	goal[1] = pos[1] + awayY * left;
	goal[2] = pos[2];
	return true;
}

/**
 * A pet whose last step aside had to end, as there was no more room, is as good as out of its owner's way: it stays
 * there while they stand still (they `moved` this far since). A second step would be a way back (#5491).
 */
stock bool Space_Stays(float from, float least, float moved)
{
	return moved < SPACE_GAP && from > least - SPACE_GAP;
}

/** Turns the place `to` round `pos`, radians. */
stock void Space_Turn(const float pos[3], float to[3], float turn)
{
	float x = to[0] - pos[0], y = to[1] - pos[1], cosine = Cosine(turn), sine = Sine(turn);
	to[0] = pos[0] + x * cosine - y * sine;
	to[1] = pos[1] + x * sine + y * cosine;
}

/** How fast the owner goes away from a walking pet; 0 when they come nearer. */
stock float Walk_Leaves(const float pos[3], const float owner[3], const float ownerVel[3])
{
	float x = owner[0] - pos[0], y = owner[1] - pos[1], away = Space_Length(x, y);
	float leaves = away > 0.1 ? (x * ownerVel[0] + y * ownerVel[1]) / away : 0.0;
	return leaves > 0.0 ? leaves : 0.0;
}

/** The speed of a walking pet that has `left` units to go: slower and slower until it is there, below 0 past it. */
stock float Walk_Brake(float left)
{
	if (left <= 0.0)
		return left * 4.0;
	float soft = left * 4.0 + (left < 5.0 ? left * 4.0 : 20.0), hard = SquareRoot(2.0 * WALK_SLOWS * left);
	return soft < hard ? soft : hard;
}

/** The speed of a walking pet: that of its owner when they go away, and what it needs to catch up. */
stock float Walk_Speed(float left, float leaves, float top)
{
	float speed = leaves + Walk_Brake(left);
	return speed < 0.0 ? 0.0 : (speed > top ? top : speed);
}

/**
 * What its path adds to the straight line to its owner, `away` units long, when it is `longer`. Bends add nothing, or it
 * comes too fast, runs past its spot and has to go back. A way round a wall counts in full: it does not stop behind that.
 */
stock float Walk_Round(float longer, float away)
{
	float round = 2.0 * (longer - WALK_BENDS - WALK_BENDS_FAR * away);
	if (round <= 0.0)
		return 0.0;
	return round < longer ? round : longer;
}

/** Its speed on another way than (wayX, wayY) gets `slower` units a second less; its speed that way stays. */
stock void Walk_Steer(float vel[3], float wayX, float wayY, float slower)
{
	float along = vel[0] * wayX + vel[1] * wayY;
	float besideX = vel[0] - along * wayX, besideY = vel[1] - along * wayY;
	float beside = Space_Length(besideX, besideY);
	float keep = beside > slower ? (beside - slower) / beside : 0.0;
	if (along < 0.0)
		along = along + slower < 0.0 ? along + slower : 0.0;
	vel[0] = along * wayX + besideX * keep;
	vel[1] = along * wayY + besideY * keep;
}

/**
 * How fast a walking pet may go through the air, so that it lands with room to stop after `left` units: it is `high`
 * over the floor there and falls at `down`. On the floor it gets `slows` units a second slower in a second.
 */
stock float Walk_Fall(float left, float high, float down, float gravity, float slows)
{
	if (left <= 0.0)
		return 0.0;
	float time = high > 0.0 ? (SquareRoot(down * down + 2.0 * gravity * high) - down) / gravity : 0.0;
	return slows * (SquareRoot(time * time + 2.0 * left / slows) - time);
}

/**
 * It is there and stands, or stands until its owner is `start` away. `rest` is where it stops. `came`: it was there and
 * ran a bit too far, with nothing in between: it stops where it is and does not go back for that.
 */
stock bool Walk_Stands(bool stood, float away, float rest, float start, float leaves, float speed, bool came)
{
	if (stood)
		return away <= start;
	return away <= (came ? start : rest + WALK_THERE) && leaves < WALK_LEAVES && speed < WALK_SLOW;
}
