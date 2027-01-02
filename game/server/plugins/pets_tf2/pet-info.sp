// pets_tf2: a pet of configs/pets.cfg (config.sp reads it).

enum struct PetInfo
{
	char name[NAME_LEN];
	char model[PLATFORM_MAX_PATH];
	char soundJump[PLATFORM_MAX_PATH];
	char animIdle[NAME_LEN];
	char animWalk[NAME_LEN];
	char animJump[NAME_LEN];
	char animKill[NAME_LEN];  // when the owner gets a kill, "" = nothing
	char animEat[NAME_LEN];   // when it eats, "" = a few little hops
	char favourite[FOOD_LEN]; // the key of the food its species likes best (#3610)
	char animAct[NAME_LEN];   // while it does its act (acts.sp), "" = nothing
	char extra[EXTRA_LEN];    // moments while it rests, with spaces between them
	int extras;               // how many of them the model has (anim.sp)
	int motion;               // MOTION_* (motion.sp)
	float moveRate;           // the speed at which its moving animation plays at its own speed, 0 = always
	float heightRest;         // a flying pet rests this high above the ground, below 0 = it stays up
	float turn;               // the direction the model's front points to, degrees from its +x axis
	float lift;               // units up for a model whose origin is not at its feet
	float feet[3];            // where the feet are in a model whose origin is far from them
	float wheels[3];          // a vehicle's own wheels: their radius, its steer pose, the first of its four wheel poses
	bool hasFeet;             // "feet" is not 0 0 0
	int acts;                 // ACT_* bits
	int parts;                // other models on its bones
	int partShow[ACT_PARTS];  // PART_*
	float partRate[ACT_PARTS]; // the speed at which a part's animation plays at its own speed, 0 = always
	int hurts;                // models for a hurt owner
	int body;                 // m_nBody
	int sounds;
	int pitch;
	int height;
	int heightCustom;
	int skin;
	int skins;
	int flags;
	bool staff; // only for staff with its flag (access.sp)
	bool canBeColored;
	bool missing; // the server does not have the model: not offered, not spawned (#48)
	float modelScale; // the size at which players see it, times the one of its model
	bool oneBone;     // its model is drawn at the square of its scale (Pet_Drawn in item.sp)
	float hat[4];             // where hats stand (hats.sp): units of the model from its origin, and how wide; 0 = nowhere
	float hatTurn;            // which way they look there
	char hatOn[NAME_LEN];     // the attachment of a head that moves, "" = none
	float hatOnAt[3];         // and where they stand and look, measured from it
	float hatOnTurn[3];
	char hatBone[NAME_LEN];   // the bone of a head that moves and has no attachment; then those two are measured from it
	float hatFlip[7];         // another place and direction while that one is upside down; the last is 1 if there is one
	int sizeMin; // the smallest and biggest an item of it can be, percent of modelScale (item.sp)
	int sizeMax;
}
