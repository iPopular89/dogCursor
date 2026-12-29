/*
 * DogCursor Windows Native Engine (C99)
 * 100% pure-C port of four_dogs.html (Q版 + Q版·新年贺岁) + desktop pet controller
 * + pointer artwork (bone, kibble bowl, gold ingot, bamboo stick with red firecrackers).
 * Zero external runtime dependencies: renders through a tiny 2D vector canvas vtable
 * (GDI+ on Windows, Cairo for local macOS verification).
 */
#ifndef DOG_ENGINE_H
#define DOG_ENGINE_H

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef enum {
  DOG_BREED_CORGI  = 0,
  DOG_BREED_HUSKY  = 1,
  DOG_BREED_COLLIE = 2,
  DOG_BREED_GOLDEN = 3,
  DOG_BREED_COUNT  = 4
} DogBreedId;

typedef enum {
  DOG_SKIN_Q        = 2,
  DOG_SKIN_NEW_YEAR = 3
} DogSkinId;

typedef enum {
  DOG_ACTION_NONE   = 0,
  DOG_ACTION_LEFT   = 1,
  DOG_ACTION_RIGHT  = 2,
  DOG_ACTION_BOTH   = 3,
  DOG_ACTION_DRAG   = 4,
  DOG_ACTION_DROP   = 5,
  DOG_ACTION_SCROLL = 6
} DogInputAction;

typedef enum {
  DOG_LINE_CAP_BUTT  = 0,
  DOG_LINE_CAP_ROUND = 1
} DogLineCap;

/* ARGB color: 0xAARRGGBB */
typedef uint32_t DogColor;

typedef struct DogCanvas DogCanvas;
struct DogCanvas {
  void *user;
  void (*save)(DogCanvas *c);
  void (*restore)(DogCanvas *c);
  void (*translate)(DogCanvas *c, float x, float y);
  void (*scale)(DogCanvas *c, float sx, float sy);
  void (*rotate)(DogCanvas *c, float radians);
  void (*transform)(DogCanvas *c, float a, float b, float c1, float d, float e, float f);
  void (*set_alpha)(DogCanvas *c, float alpha);
  float (*get_alpha)(DogCanvas *c);

  void (*begin_path)(DogCanvas *c);
  void (*move_to)(DogCanvas *c, float x, float y);
  void (*line_to)(DogCanvas *c, float x, float y);
  void (*quad_to)(DogCanvas *c, float cx, float cy, float x, float y);
  void (*cubic_to)(DogCanvas *c, float c1x, float c1y, float c2x, float c2y, float x, float y);
  void (*close_path)(DogCanvas *c);
  void (*add_ellipse)(DogCanvas *c, float cx, float cy, float rx, float ry, float rot_rad);

  void (*fill)(DogCanvas *c, DogColor color);
  void (*fill_grad)(DogCanvas *c, float x0, float y0, float x1, float y1,
                    const DogColor *colors, const float *stops, int count);
  void (*stroke)(DogCanvas *c, DogColor color, float width, DogLineCap cap);
  void (*clip)(DogCanvas *c);
};

/* Pose structure matching CatPose / four_dogs.html */
typedef struct {
  struct { float x, y, z, yaw, pitch, roll, pivotY, squash; } root;
  struct { float x, y, z, roll; } pelvis;
  struct { float x, y, z, roll; } chest;
  struct { float x, y, z, yaw, pitch, roll; } head;
  struct { float pitch, splay; } earL, earR;
  struct { float x, y, z, curl; } legFL, legFR, legBL, legBR;
  struct { float lift, side, curlUp, curlSide, wave, phase, ground; } tail;
  struct { float open, lookX, lookY, happy; } eyes;
  struct { float open, pant; } mouth;
  struct { float alpha, scale; } shadow;
  struct { float zzz, hearts, bark, impactL, impactR, phase; int boil; } fx;
} DogPose;

typedef enum {
  DOG_STATE_IDLE = 0,
  DOG_STATE_WALK,
  DOG_STATE_RUN,
  DOG_STATE_SIT,
  DOG_STATE_LIEDOWN,
  DOG_STATE_SLEEP,
  DOG_STATE_WAKE,
  DOG_STATE_ROLL,
  DOG_STATE_SPIN
} DogMotionState;

typedef struct {
  float x, y;
  double t;
} DogTrailPoint;

/* Desktop pet motion & interaction controller (compact, zero heap alloc) */
typedef struct {
  DogBreedId breed;
  DogSkinId skin;
  float scale;
  float view_w, view_h;

  /* World/screen positions (screen px) */
  float x, y;
  float draw_x, draw_y;
  float ptr_x, ptr_y;
  float last_ptr_x, last_ptr_y;
  float vx, vy;
  float speed;
  float yaw;
  float gait_phase;
  float wag_phase;

  /* Attention, eyes, tilt, blink */
  float attention;
  float eye_turn;
  float head_turn;
  float head_tilt;
  float tilt_dir;
  double last_move_sec;
  double next_blink_sec;
  double blink_start_sec;
  uint32_t rng_state;

  /* Pointer clearance smooth offset */
  float clear_ox, clear_oy;

  /* State machine */
  DogMotionState state;
  double state_t;
  double idle_sec;

  /* One-shot overlays */
  bool paw_active;
  int paw_side; /* 1=L, 2=R, 3=both */
  float paw_t;

  bool held;
  float stretch_g;
  double released_sec;

  float roll_vel;
  float roll_phase;
  double roll_until_sec;

  float spin_t;
  double last_circle_sec;

  /* Gesture ring buffer */
  DogTrailPoint trail[64];
  int trail_len;

  /* Pose blending on discrete transitions */
  DogPose prev_pose;
  DogPose cur_pose;
  float blend_t;
  float blend_dur;
  bool has_pose;
} DogAppState;

/* Lifecycle & controller API */
void dog_pose_rest(DogPose *p);
void dog_state_init(DogAppState *st, float x, float y, float scale,
                    DogBreedId breed, DogSkinId skin, float view_w, float view_h, double now_sec);
void dog_state_set_bounds(DogAppState *st, float view_w, float view_h);
void dog_state_input(DogAppState *st, float x, float y, DogBreedId breed, DogSkinId skin,
                     float scale, DogInputAction action, float scroll_dx, float scroll_dy, double now_sec);
void dog_state_step(DogAppState *st, float dt, double now_sec);

/* Direct 3D dog renderer (exact four_dogs.html + New Year cosmetics) */
void dog_render(DogCanvas *c, const DogPose *source_pose, DogBreedId breed_id,
                float x, float y, float scale, double time_sec, bool festive);

/* Pointer icon renderer (44x44 logical space, centered hotspot at 22,22)
 * festive=false: bone (bowl=false) / coral kibble bowl (bowl=true)
 * festive=true : gold ingot 金元宝 (bowl=false) / bamboo stick with red firecrackers 鞭炮 (bowl=true)
 */
void dog_render_pointer(DogCanvas *c, float size_px, bool festive, bool bowl);

/* Cute tray icon renderer (32x32 logical space) */
void dog_render_tray_icon(DogCanvas *c, float size_px, bool festive);

#ifdef __cplusplus
}
#endif

#endif /* DOG_ENGINE_H */
