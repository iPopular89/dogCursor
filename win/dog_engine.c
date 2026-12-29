/*
 * DogCursor Windows Native Engine (C99)
 * 1:1 port of four_dogs.html (Q版 + Q版·新年贺岁) + desktop pet motion controller
 * + pointer artwork (bone, bowl, gold ingot, bamboo stick with red firecrackers).
 */
#include "dog_engine.h"
#include <math.h>
#include <string.h>
#include <stdlib.h>

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

static const float PI_F   = 3.14159265358979323846f;
static const float TAU_F  = 6.28318530717958647692f;
static const float DEG_F  = 0.01745329251994329577f;
static const float SIN_E  = 0.37460659341591203541f; /* sin(22 deg) */
static const float COS_E  = 0.92718385456678740081f; /* cos(22 deg) */

/* ============================================================================
 * 1. Math & 3D Vector Helpers
 * ============================================================================ */
static inline float clampf(float v, float lo, float hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}
static inline float mixf(float a, float b, float t) {
  return a + (b - a) * t;
}
static inline float smoothf(float x, float e0, float e1) {
  float t = clampf((x - e0) / (e1 - e0), 0.0f, 1.0f);
  return t * t * (3.0f - 2.0f * t);
}
static inline float bumpf(float t, float center, float width) {
  float d = fabsf(t - center) / width;
  return d >= 1.0f ? 0.0f : 0.5f * (1.0f + cosf(d * PI_F));
}
static inline float wrap_angle(float a) {
  return atan2f(sinf(a), cosf(a));
}
static inline float approachf(float cur, float tgt, float rate, float dt) {
  return cur + (tgt - cur) * (1.0f - expf(-rate * dt));
}
static inline float minf(float a, float b) { return a < b ? a : b; }
static inline float maxf(float a, float b) { return a > b ? a : b; }
static inline float hypot2f(float x, float y) { return sqrtf(x * x + y * y); }
static inline float hypot3f(float x, float y, float z) { return sqrtf(x * x + y * y + z * z); }

typedef struct { float x, y, z; } Vec3;
typedef struct { float x, y, depth; } Proj2;

static inline Vec3 V3(float x, float y, float z) { Vec3 v = {x, y, z}; return v; }
static inline Vec3 v3_add(Vec3 a, Vec3 b, float s) { return V3(a.x + b.x * s, a.y + b.y * s, a.z + b.z * s); }
static inline Vec3 v3_sub(Vec3 a, Vec3 b) { return V3(a.x - b.x, a.y - b.y, a.z - b.z); }
static inline Vec3 v3_scale(Vec3 a, float s) { return V3(a.x * s, a.y * s, a.z * s); }
static inline float v3_dot(Vec3 a, Vec3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static inline float v3_len(Vec3 a) { return hypot3f(a.x, a.y, a.z); }
static inline Vec3 v3_nrm(Vec3 a, Vec3 fb) {
  float l = v3_len(a);
  return l > 1e-6f ? V3(a.x / l, a.y / l, a.z / l) : fb;
}
static inline Vec3 v3_lerp(Vec3 a, Vec3 b, float t) {
  return V3(mixf(a.x, b.x, t), mixf(a.y, b.y, t), mixf(a.z, b.z, t));
}
static inline Vec3 v3_cross(Vec3 a, Vec3 b) {
  return V3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
}
static inline Vec3 v3_bezier(Vec3 a, Vec3 b, Vec3 c, float t) {
  float u = 1.0f - t, u2 = u * u, uv = 2.0f * u * t, t2 = t * t;
  return V3(a.x * u2 + b.x * uv + c.x * t2,
            a.y * u2 + b.y * uv + c.y * t2,
            a.z * u2 + b.z * uv + c.z * t2);
}
static inline Vec3 v3_rot_axis(Vec3 v, Vec3 axis, float ang) {
  float c = cosf(ang), s = sinf(ang), d = v3_dot(v, axis) * (1.0f - c);
  Vec3 cr = v3_cross(axis, v);
  return V3(v.x * c + cr.x * s + axis.x * d,
            v.y * c + cr.y * s + axis.y * d,
            v.z * c + cr.z * s + axis.z * d);
}
static inline Proj2 project_pt(Vec3 p) {
  Proj2 q = { p.x, p.z * SIN_E - p.y * COS_E, p.z * COS_E + p.y * SIN_E };
  return q;
}

static inline DogColor color_with_alpha(DogColor c, float a) {
  uint8_t aa = (uint8_t)clampf(a * 255.0f + 0.5f, 0.0f, 255.0f);
  return (c & 0x00FFFFFFu) | ((uint32_t)aa << 24);
}

/* ============================================================================
 * 2. Breed Definitions (Exact four_dogs.html configs)
 * ============================================================================ */
#define COL_STICKER         0xFFF6F6F3u
#define COL_INK             0xFF1A130Fu
#define COL_AMBER           0xFFF3B63Fu
#define COL_TONGUE          0xFFF28B92u
#define COL_MOUTH           0xFF721A26u
#define COL_NOSE            0xFF171110u
#define COL_FESTIVE_RED     0xFFD62828u
#define COL_FESTIVE_RED_HI  0xFFF03E36u
#define COL_FESTIVE_RED_DK  0xFF961515u
#define COL_FESTIVE_GOLD    0xFFF7C948u
#define COL_FESTIVE_GOLD_HI 0xFFFFEC99u
#define COL_FESTIVE_GOLD_RM 0xFFB5740Eu

typedef enum { EAR_UPRIGHT = 0, EAR_FLOPPY = 1, EAR_TIPPED = 2 } EarType;

typedef struct { float x, y, z, r[3]; } HeadEllSpec;

typedef struct {
  const char *word;
  DogColor fur, rim, earCol, cream, eye, lid, pupil, iris, innerEar;
  bool hasIris, hasInnerEar;
  EarType earType;
  /* upright */
  float tipX, tipY, tipZ, earH, wMul, thMul, baseSplay;
  /* floppy / tipped */
  float earX, earY, earZ, earLen, earFlare, bendAt;
  float earThick[5], earWide[5];
  float headScale, headPull;
  float skull[3];
  HeadEllSpec muzzle[3];
  HeadEllSpec nose;
  float jawHy, jawHz, jawY, jawZ, jawR;
  float bPelvis[2], bMid[2], bChest[2], bNeck[2], bFront[2], bBack[2][2], bPaw, bFoot[3];
  float lUpper, lFore, lThigh, lShin, lLow, lLong;
  int tailN;
  float tailLen, tailR0, tailR1, tailLift, tailCurlUp;
  bool tailTipCream;
  float eyeAz, eyeEl, eyeR;
  bool chestBib, socks, cheekMask, huskyMask, brows, blaze, whiteRump, softMuzzle, tallBib, isCorgi;
  float sockH;
} BreedCfg;

/* Order matches DogBreedId: 0=corgi, 1=husky, 2=collie, 3=golden */
static const BreedCfg BREEDS[DOG_BREED_COUNT] = {
  /* 0: Corgi */
  {
    "ARF",
    0xFFDF923Fu, 0xFF934B10u, 0xFFDF923Fu, 0xFFFFF7EAu, 0xFFFFF6E8u, 0xFF331707u, 0xFF1A0C04u, 0, 0xFFF5B2ACu,
    false, true, EAR_UPRIGHT,
    20.6f, 45.8f, -1.4f, 29.2f, 1.25f, 0.92f, 0.25f,
    0, 0, 0, 0, 0, 0, {0}, {0},
    0.87f, 0.88f, {25.0f, 20.2f, 20.6f},
    { {0, -6.0f, 11.8f, {12.0f, 8.0f, 8.5f}},
      {0, -6.4f, 20.4f, {9.4f, 6.8f, 7.2f}},
      {0, -6.6f, 26.2f, {7.4f, 5.5f, 5.5f}} },
    {0, -3.2f, 30.6f, {4.1f, 3.1f, 2.9f}},
    -8.2f, 10.5f, -1.8f, 13.0f, 6.4f,
    {16.0f, 19.4f}, {15.4f, 19.2f}, {16.6f, 18.6f}, {12.6f, 14.0f}, {7.0f, 6.0f},
    {{9.2f, 11.6f}, {7.3f, 9.2f}}, 4.8f, {4.4f, 6.6f, 5.0f},
    8.2f, 8.0f, 8.8f, 8.4f, 7.2f, 6.2f,
    6, 9.5f, 5.8f, 4.9f, 24.0f * 0.0174532925f, 24.0f * 0.0174532925f, true,
    0.46f, 0.21f, 5.2f,
    true, true, true, false, false, true, true, false, false, true, 0.36f
  },
  /* 1: Husky */
  {
    "AWOO",
    0xFF4A5360u, 0xFF222831u, 0xFF3D4550u, 0xFFF7F9FCu, 0xFF26303Bu, 0xFF222831u, 0xFF10161Fu, 0xFF7EE0FFu, 0xFFE2D4D2u,
    true, true, EAR_UPRIGHT,
    14.4f, 42.6f, -2.0f, 25.0f, 0.94f, 0.98f, -0.04f,
    0, 0, 0, 0, 0, 0, {0}, {0},
    0.86f, 0.85f, {24.4f, 20.4f, 21.4f},
    { {0, -6.2f, 12.2f, {11.8f, 8.0f, 8.8f}},
      {0, -6.6f, 21.6f, {9.2f, 6.9f, 7.6f}},
      {0, -6.8f, 28.4f, {7.4f, 5.6f, 5.8f}} },
    {0, -3.4f, 32.8f, {4.1f, 3.1f, 2.9f}},
    -8.2f, 11.2f, -1.9f, 14.2f, 6.5f,
    {14.4f, 18.2f}, {14.2f, 18.4f}, {16.0f, 18.0f}, {12.4f, 14.0f}, {7.1f, 6.1f},
    {{8.6f, 11.4f}, {7.0f, 9.0f}}, 4.9f, {4.4f, 6.8f, 5.0f},
    11.2f, 11.0f, 12.0f, 11.4f, 0.0f, 0.0f,
    12, 43.0f, 6.0f, 4.4f, 56.0f * 0.0174532925f, 112.0f * 0.0174532925f, true,
    0.45f, 0.22f, 5.3f,
    true, true, false, true, true, true, false, false, false, false, 0.52f
  },
  /* 2: Border Collie */
  {
    "WOOF",
    0xFF1E2228u, 0xFF565F6Du, 0xFF1E2228u, 0xFFF8F9FBu, 0xFFEAB949u, 0xFFEAB949u, 0xFF15100Au, 0xFFE5AE3Eu, 0xFF49454Au,
    true, true, EAR_TIPPED,
    0, 0, 0, 0, 0, 0, 0,
    14.8f, 16.5f, -1.8f, 26.5f, 0, 0.52f, {0}, {0},
    0.85f, 0.86f, {24.0f, 20.0f, 21.2f},
    { {0, -6.2f, 12.0f, {11.6f, 7.8f, 8.6f}},
      {0, -6.6f, 21.2f, {9.0f, 6.6f, 7.4f}},
      {0, -6.8f, 27.8f, {7.2f, 5.4f, 5.6f}} },
    {0, -3.4f, 32.2f, {4.0f, 3.0f, 2.8f}},
    -8.2f, 11.0f, -1.9f, 13.8f, 6.4f,
    {13.8f, 17.6f}, {13.4f, 17.6f}, {15.2f, 17.2f}, {11.8f, 13.4f}, {6.9f, 5.9f},
    {{8.4f, 11.2f}, {6.8f, 8.8f}}, 4.8f, {4.3f, 6.7f, 4.9f},
    11.2f, 11.0f, 12.2f, 11.4f, 0.0f, 0.0f,
    12, 43.0f, 5.8f, 4.0f, 36.0f * 0.0174532925f, 62.0f * 0.0174532925f, true,
    0.45f, 0.22f, 5.2f,
    true, true, false, false, false, true, false, false, true, false, 0.46f
  },
  /* 3: Golden Retriever */
  {
    "WOOF",
    0xFFE4AE50u, 0xFF9A651Au, 0xFFC78A32u, 0xFFFFF0C9u, 0xFFFFF4D8u, 0xFF3E2209u, 0xFF201106u, 0, 0,
    false, false, EAR_FLOPPY,
    0, 0, 0, 0, 0, 0, 0,
    18.8f, 12.4f, -2.6f, 27.5f, 0.20f, 0,
    {2.8f, 3.8f, 4.4f, 4.1f, 3.0f}, {6.8f, 8.8f, 9.5f, 8.8f, 5.8f},
    0.89f, 0.85f, {25.6f, 21.2f, 21.2f},
    { {0, -6.6f, 11.8f, {13.2f, 8.6f, 9.0f}},
      {0, -7.0f, 21.2f, {10.6f, 7.6f, 8.0f}},
      {0, -7.1f, 28.0f, {8.6f, 6.4f, 6.5f}} },
    {0, -3.2f, 32.5f, {4.5f, 3.4f, 3.1f}},
    -8.6f, 11.4f, -2.0f, 14.4f, 7.4f,
    {15.4f, 19.2f}, {15.2f, 19.4f}, {17.0f, 18.8f}, {13.4f, 14.8f}, {7.6f, 6.5f},
    {{9.0f, 12.0f}, {7.5f, 9.6f}}, 5.2f, {4.6f, 7.1f, 5.3f},
    11.0f, 10.8f, 11.8f, 11.2f, 0.0f, 0.0f,
    12, 44.0f, 6.2f, 4.2f, 42.0f * 0.0174532925f, 54.0f * 0.0174532925f, true,
    0.45f, 0.23f, 5.2f,
    true, true, false, false, false, false, false, true, false, false, 0.24f
  }
};

/* ============================================================================
 * 3. 3D Skeleton, Two-Bone IK & Three Ear Builders
 * ============================================================================ */
typedef struct {
  float x, y, z, hw, hh, th, a, b;
} EarSeg;

typedef struct {
  Vec3 hip, knee, paw, foot, dir;
  int side;
  bool front;
} SolvedLeg;

typedef struct {
  float rx, ry, rz, pivotY, sq, kx, lift;
  float cy, sy, cp, sp, cr, sr;
} RootFrame;

static RootFrame make_root_frame(const DogPose *pose) {
  RootFrame f;
  f.rx = pose->root.x; f.ry = pose->root.y; f.rz = pose->root.z;
  f.pivotY = pose->root.pivotY;
  f.sq = clampf(pose->root.squash > 0.01f ? pose->root.squash : 1.0f, 0.4f, 2.0f);
  f.kx = 1.0f / sqrtf(f.sq);
  f.lift = 0.0f;
  f.cy = cosf(pose->root.yaw);   f.sy = sinf(pose->root.yaw);
  f.cp = cosf(pose->root.pitch); f.sp = sinf(pose->root.pitch);
  f.cr = cosf(pose->root.roll);  f.sr = sinf(pose->root.roll);
  return f;
}

static inline Vec3 rf_rot(const RootFrame *f, float x, float y, float z) {
  float x1 = x * f->cr - y * f->sr, y1 = x * f->sr + y * f->cr;
  float y2 = y1 * f->cp - z * f->sp, z2 = y1 * f->sp + z * f->cp;
  return V3(x1 * f->cy + z2 * f->sy, y2, -x1 * f->sy + z2 * f->cy);
}
static inline Vec3 rf_dir(const RootFrame *f, Vec3 v) { return rf_rot(f, v.x, v.y, v.z); }
static inline Vec3 rf_vec(const RootFrame *f, Vec3 v) { return rf_rot(f, v.x * f->kx, v.y * f->sq, v.z * f->kx); }
static inline Vec3 rf_pt(const RootFrame *f, Vec3 v) {
  Vec3 r = rf_rot(f, v.x * f->kx, v.y * f->sq - f->pivotY, v.z * f->kx);
  return V3(r.x + f->rx, r.y + f->pivotY + f->ry + f->lift, r.z + f->rz);
}

typedef struct {
  RootFrame F;
  float up, sl;
  Vec3 back, pelvis, chest, mid, neckCtl, head;
  Vec3 hx, hy, hz;
  SolvedLeg legs[4]; /* FL, FR, BL, BR */
  Vec3 tail[14];
  float tailR[14];
  int tailCount;
  EarSeg earL[8], earR[8];
  int earLCount, earRCount;
  Vec3 earLTip, earRTip;
} DogRigSolved;

static inline Vec3 rig_hp(const DogRigSolved *rig, float x, float y, float z) {
  return V3(
    rig->head.x + rig->hx.x * x + rig->hy.x * y + rig->hz.x * z,
    rig->head.y + rig->hx.y * x + rig->hy.y * y + rig->hz.y * z,
    rig->head.z + rig->hx.z * x + rig->hy.z * y + rig->hz.z * z
  );
}

static void solve_two_bone_ik(Vec3 hip, Vec3 target, float l1, float l2, Vec3 pole, Vec3 *out_knee, Vec3 *out_paw) {
  Vec3 diff = v3_sub(target, hip);
  float dist = v3_len(diff);
  float maxReach = (l1 + l2) * 0.985f;
  Vec3 paw = target;
  if (dist > maxReach) {
    float stretch = minf(dist / maxReach, 1.65f);
    l1 *= stretch; l2 *= stretch;
    if (dist > maxReach * 1.65f) {
      paw = v3_add(hip, diff, (maxReach * 1.65f) / dist);
      diff = v3_sub(paw, hip);
      dist = maxReach * 1.65f;
    }
  }
  Vec3 dir = v3_nrm(diff, V3(0, -1, 0));
  float d = maxf(dist, fabsf(l1 - l2) + 0.5f);
  Vec3 bend = v3_add(pole, dir, -v3_dot(pole, dir));
  if (v3_len(bend) < 0.05f) bend = v3_add(V3(0, 1, 0), dir, -dir.y);
  bend = v3_nrm(bend, V3(0, 1, 0));
  float along = clampf((l1 * l1 - l2 * l2 + d * d) / (2.0f * d), -l1, l1);
  float perp = sqrtf(maxf(0.0f, l1 * l1 - along * along));
  *out_knee = v3_add(v3_add(hip, dir, along), bend, perp);
  *out_paw = paw;
}

static void head_local_gravity(const DogPose *pose, float grav[3]) {
  float x = 0.0f, y = -1.0f, z = 0.0f;
  float rots[2][3] = {
    { pose->root.yaw, pose->root.pitch, pose->root.roll },
    { pose->head.yaw, pose->head.pitch, pose->head.roll }
  };
  for (int i = 0; i < 2; i++) {
    float c, s, t;
    c = cosf(rots[i][0]); s = sinf(rots[i][0]);
    t = x * c - z * s; z = x * s + z * c; x = t;
    c = cosf(rots[i][1]); s = sinf(rots[i][1]);
    t = y * c + z * s; z = -y * s + z * c; y = t;
    c = cosf(rots[i][2]); s = sinf(rots[i][2]);
    t = x * c + y * s; y = -x * s + y * c; x = t;
  }
  grav[0] = x; grav[1] = y; grav[2] = z;
}

static int build_floppy_ear(int side, float ep_pitch, float ep_splay, const BreedCfg *b,
                            const float grav[3], float floorLocal, EarSeg out[8]) {
  const int steps = 16;
  float splay = 1.45f * ep_splay, pitch = 1.05f * ep_pitch;
  float dx = grav[0] + side * (splay + b->earFlare);
  float dy = grav[1] - 0.22f;
  float dz = clampf(grav[2], -0.8f, 0.4f) - pitch;
  float dl = hypot3f(dx, dy, dz); if (dl < 1e-6f) dl = 1.0f;
  dx /= dl; dy /= dl; dz /= dl;

  float pts[17][3];
  pts[0][0] = side * b->earX; pts[0][1] = b->earY; pts[0][2] = b->earZ;
  float x = pts[0][0], y = pts[0][1], z = pts[0][2];
  float floorLim = floorLocal - 2.6f;
  for (int i = 1; i <= steps; i++) {
    float blend = smoothf((float)i / steps, 0.0f, 0.45f);
    float vx = side * 0.5f * (1.0f - blend) + dx * blend;
    float vy = -0.78f * (1.0f - blend) + dy * blend;
    float vz = dz * blend;
    float pen = x * grav[0] + y * grav[1] + z * grav[2] - floorLim;
    if (pen > -3.0f) {
      float w = smoothf(pen, -3.0f, 0.0f);
      float vn = maxf(0.0f, vx * grav[0] + vy * grav[1] + vz * grav[2]) * w;
      vx += side * 0.35f * w - vn * grav[0];
      vy -= vn * grav[1];
      vz -= vn * grav[2];
    }
    float vl = hypot3f(vx, vy, vz); if (vl < 1e-6f) vl = 1.0f;
    float stepLen = b->earLen / steps / vl;
    x += vx * stepLen; y += vy * stepLen; z += vz * stepLen;
    pen = x * grav[0] + y * grav[1] + z * grav[2] - floorLim;
    if (pen > 0.0f) { x -= pen * grav[0]; y -= pen * grav[1]; z -= pen * grav[2]; }
    float ell = hypot3f(x / (b->skull[0] + 1.4f), y / (b->skull[1] + 1.4f), z / (b->skull[2] + 1.4f));
    if (ell < 1.0f && ell > 1e-6f) { x /= ell; y /= ell; z /= ell; }
    pts[i][0] = x; pts[i][1] = y; pts[i][2] = z;
  }
  for (int it = 0; it < 10; it++) {
    for (int i = 1; i < steps; i++) {
      for (int k = 0; k < 3; k++)
        pts[i][k] = (pts[i - 1][k] + 2.0f * pts[i][k] + pts[i + 1][k]) * 0.25f;
    }
  }
  const int outN = 8;
  for (int i = 0; i < outN; i++) {
    float u = 1.0f - (float)i / (outN - 1);
    int idx = (int)floorf(u * steps);
    if (idx > steps - 1) idx = steps - 1;
    float frac = u * steps - idx;
    int prev = idx > 0 ? idx - 1 : 0;
    int next = idx + 2 < steps ? idx + 2 : steps;
    float tx = pts[next][0] - pts[prev][0];
    float ty = pts[next][1] - pts[prev][1];
    float tz = pts[next][2] - pts[prev][2];
    float tl = hypot3f(tx, ty, tz); if (tl < 1e-6f) tl = 1.0f;
    tx /= tl; ty /= tl; tz /= tl;
    float k = u * 4.0f;
    int ki = (int)floorf(k); if (ki > 3) ki = 3;
    float kf = smoothf(k - ki, 0.0f, 1.0f);
    out[i].x  = pts[idx][0] + (pts[idx + 1][0] - pts[idx][0]) * frac;
    out[i].y  = pts[idx][1] + (pts[idx + 1][1] - pts[idx][1]) * frac;
    out[i].z  = pts[idx][2] + (pts[idx + 1][2] - pts[idx][2]) * frac;
    out[i].hw = mixf(b->earThick[ki], b->earThick[ki + 1], kf);
    out[i].hh = 3.6f;
    out[i].th = mixf(b->earWide[ki], b->earWide[ki + 1], kf);
    out[i].a  = asinf(clampf(-tz, -0.96f, 0.96f));
    out[i].b  = atan2f(tx, -ty);
  }
  return outN;
}

static int build_upright_ear(int side, float ep_pitch, float ep_splay, const BreedCfg *b, EarSeg out[8]) {
  const int n = 7;
  for (int i = 0; i < n; i++) {
    float g = (float)i / (n - 1);
    float d = b->earH * (0.4f * g + 0.6f * g * g);
    float pO = 10.6f * powf(1.0f - powf(1.0f - minf(d / 34.0f, 1.0f), 1.85f), 0.86f);
    float pI = 12.2f * powf(1.0f - powf(1.0f - minf(d / 34.0f, 1.0f), 1.55f), 0.86f);
    float pT =  8.8f * powf(1.0f - powf(1.0f - minf(d / 34.0f, 1.0f), 1.50f), 0.86f);
    float oW = (1.0f + pO) * b->wMul;
    float iW = (1.0f + pI) * b->wMul;
    float th = (1.0f + pT) * b->thMul;
    float flex = smoothf(-d, -34.0f, -10.0f);
    float gx = b->tipX + (oW - iW) * 0.5f, gy = b->tipY - d, gz = b->tipZ + 0.06f * d;
    float px = 15.0f, py = 13.0f, pz = -2.0f;
    float ha = -ep_pitch * flex;
    float hb = -(ep_splay + b->baseSplay) * flex;
    float x = gx - px, y = gy - py, z = gz - pz, t;
    t = y * cosf(ha) - z * sinf(ha); z = y * sinf(ha) + z * cosf(ha); y = t;
    t = x * cosf(hb) - y * sinf(hb); y = x * sinf(hb) + y * cosf(hb); x = t;
    out[i].x  = side * (px + x);
    out[i].y  = py + y;
    out[i].z  = pz + z;
    out[i].hw = (oW + iW) * 0.5f;
    out[i].hh = 1.2f + 0.03f * d;
    out[i].th = th;
    out[i].a  = ha;
    out[i].b  = side * hb;
  }
  return n;
}

static int build_tipped_ear(int side, float ep_pitch, float ep_splay, const BreedCfg *b, EarSeg out[8]) {
  const int steps = 12;
  float splay = clampf(ep_splay, -0.5f, 0.8f);
  float pitch = clampf(ep_pitch, -0.4f, 1.0f);
  float pts[13][3];
  pts[0][0] = side * b->earX; pts[0][1] = b->earY; pts[0][2] = b->earZ;
  float x = pts[0][0], y = pts[0][1], z = pts[0][2];
  float segL = b->earLen / steps;
  for (int i = 1; i <= steps; i++) {
    float u = (float)i / steps;
    float bend = smoothf(u, b->bendAt - 0.14f, b->bendAt + 0.24f);
    float vx = side * mixf(0.36f + splay * 0.35f, 0.52f + splay * 0.45f, bend);
    float vy = mixf(0.92f, -0.44f, bend);
    float vz = mixf(0.08f - pitch * 0.45f, 0.78f - pitch * 0.55f, bend);
    float vl = hypot3f(vx, vy, vz); if (vl < 1e-6f) vl = 1.0f;
    x += (vx / vl) * segL; y += (vy / vl) * segL; z += (vz / vl) * segL;
    pts[i][0] = x; pts[i][1] = y; pts[i][2] = z;
  }
  const int outN = 8;
  for (int i = 0; i < outN; i++) {
    float u = 1.0f - (float)i / (outN - 1);
    int idx = (int)floorf(u * steps);
    if (idx > steps - 1) idx = steps - 1;
    float frac = u * steps - idx;
    int prev = idx > 0 ? idx - 1 : 0;
    int next = idx + 2 < steps ? idx + 2 : steps;
    float tx = pts[next][0] - pts[prev][0];
    float ty = pts[next][1] - pts[prev][1];
    float tz = pts[next][2] - pts[prev][2];
    float tl = hypot3f(tx, ty, tz); if (tl < 1e-6f) tl = 1.0f;
    tx /= tl; ty /= tl; tz /= tl;
    out[i].x  = pts[idx][0] + (pts[idx + 1][0] - pts[idx][0]) * frac;
    out[i].y  = pts[idx][1] + (pts[idx + 1][1] - pts[idx][1]) * frac;
    out[i].z  = pts[idx][2] + (pts[idx + 1][2] - pts[idx][2]) * frac;
    out[i].hw = mixf(10.6f, 2.2f, powf(u, 1.15f));
    out[i].hh = 2.6f;
    out[i].th = mixf(5.2f, 1.7f, u);
    out[i].a  = asinf(clampf(-tz, -0.95f, 0.95f));
    out[i].b  = atan2f(tx, ty) * 0.45f;
  }
  return outN;
}

static void solve_rig(const DogPose *pose, const BreedCfg *b, DogRigSolved *rig) {
  rig->F = make_root_frame(pose);
  Vec3 pel = V3(pose->pelvis.x, pose->pelvis.y, pose->pelvis.z);
  Vec3 ch  = V3(pose->chest.x,  pose->chest.y,  pose->chest.z);
  Vec3 spineVec = v3_sub(ch, pel);
  Vec3 spineDir = v3_nrm(spineVec, V3(0, 0, 1));
  float spineLen = v3_len(spineVec);
  float upFactor = smoothf(spineDir.y, 0.05f, 0.85f);
  Vec3 fwd = v3_nrm(V3(spineVec.x, 0.0f, maxf(spineVec.z, -6.0f) + 9.0f + 6.0f * upFactor), V3(0, 0, 1));
  Vec3 sideV = V3(fwd.z, 0.0f, -fwd.x);

  Vec3 back = V3(-fwd.x * upFactor, 1.0f - upFactor, -fwd.z * upFactor);
  back = v3_nrm(v3_add(back, spineDir, -v3_dot(back, spineDir)), V3(0, 1, 0));
  float arch = clampf(1.4f + (28.0f - spineLen) * 0.34f, -2.0f, 7.0f);
  Vec3 mid = v3_add(v3_lerp(pel, ch, 0.5f), back, arch);
  float minY = minf(rf_pt(&rig->F, pel).y - pose->root.y, rf_pt(&rig->F, ch).y - pose->root.y);
  rig->F.lift = maxf(0.0f, 7.5f - minY);

  float cy = cosf(pose->head.yaw), sy = sinf(pose->head.yaw);
  float cp = cosf(pose->head.pitch), sp = sinf(pose->head.pitch);
  float cr = cosf(pose->head.roll), sr = sinf(pose->head.roll);
  float hs = b->headScale;

  Vec3 rhx, rhy, rhz;
  {
    float x1 = hs * cr, y1 = hs * sr;
    float y2 = y1 * cp, z2 = y1 * sp;
    rhx = V3(x1 * cy + z2 * sy, y2, -x1 * sy + z2 * cy);
  }
  {
    float x1 = -hs * sr, y1 = hs * cr;
    float y2 = y1 * cp, z2 = y1 * sp;
    rhy = V3(x1 * cy + z2 * sy, y2, -x1 * sy + z2 * cy);
  }
  {
    float y2 = -hs * sp, z2 = hs * cp;
    rhz = V3(z2 * sy, y2, z2 * cy);
  }
  rig->hx = rf_vec(&rig->F, rhx);
  rig->hy = rf_vec(&rig->F, rhy);
  rig->hz = rf_vec(&rig->F, rhz);

  Vec3 headPos = rf_pt(&rig->F, v3_lerp(ch, V3(pose->head.x, pose->head.y, pose->head.z), b->headPull));
  float skullHalfY = hypot3f(rig->hx.y * b->skull[0], rig->hy.y * b->skull[1], rig->hz.y * b->skull[2]);
  headPos.y += maxf(0.0f, skullHalfY - (headPos.y - pose->root.y));
  rig->head = headPos;

  rig->up = upFactor;
  rig->sl = spineLen;
  rig->back = rf_dir(&rig->F, back);
  rig->pelvis = rf_pt(&rig->F, pel);
  rig->chest = rf_pt(&rig->F, ch);
  rig->mid = rf_pt(&rig->F, mid);
  rig->neckCtl = rf_pt(&rig->F, v3_add(ch, spineDir, 6.0f));

  const float leg_coords[4][4] = {
    { pose->legFL.x, pose->legFL.y, pose->legFL.z, pose->legFL.curl },
    { pose->legFR.x, pose->legFR.y, pose->legFR.z, pose->legFR.curl },
    { pose->legBL.x, pose->legBL.y, pose->legBL.z, pose->legBL.curl },
    { pose->legBR.x, pose->legBR.y, pose->legBR.z, pose->legBR.curl }
  };
  const int sides[4] = { 1, -1, 1, -1 };
  const bool fronts[4] = { true, true, false, false };

  for (int li = 0; li < 4; li++) {
    int side = sides[li];
    bool isFront = fronts[li];
    Vec3 ctr = isFront ? ch : pel;
    float sx = isFront ? 8.6f : 9.0f + 2.0f * upFactor;
    float syo = isFront ? 5.0f + upFactor : 5.0f - 3.8f * upFactor;
    float sz = isFront ? 1.0f + 9.0f * upFactor : 2.5f * upFactor;
    float roll = isFront ? pose->chest.roll : pose->pelvis.roll;
    float crr = cosf(roll), srr = sinf(roll), u = side * sx, v = -syo;
    Vec3 hipLocal = v3_add(v3_add(V3(ctr.x, ctr.y + u * srr + v * crr, ctr.z),
                                  sideV, u * crr - v * srr), fwd, sz);

    float liftW = smoothf(leg_coords[li][1], 4.0f, 16.0f);
    float curl = clampf(leg_coords[li][3], 0.0f, 1.0f);
    Vec3 footFwd0 = v3_nrm(v3_add(V3(0.1f * side, 0.0f, 1.0f), fwd, 0.6f), V3(0, 0, 1));
    Vec3 target = V3(leg_coords[li][0], leg_coords[li][1] + 4.5f, leg_coords[li][2]);
    Vec3 toT = v3_nrm(v3_sub(target, hipLocal), V3(0, -1, 0));
    Vec3 cVec = v3_cross(toT, sideV);
    float sgn = isFront ? -1.0f : 1.0f;
    float dts = v3_dot(toT, sideV);
    Vec3 pole = v3_add(v3_add(V3(cVec.x * sgn, cVec.y * sgn, cVec.z * sgn),
                              isFront ? V3(0, 1, 0) : fwd, 0.65f * sgn * dts * dts),
                       sideV, 0.25f * side);
    Vec3 kneeLocal, pawLocal;
    if (isFront) solve_two_bone_ik(hipLocal, target, b->lUpper, b->lFore, pole, &kneeLocal, &pawLocal);
    else         solve_two_bone_ik(hipLocal, target, b->lThigh, b->lShin, pole, &kneeLocal, &pawLocal);

    Vec3 shinDir = v3_nrm(v3_add(v3_nrm(v3_sub(pawLocal, kneeLocal), V3(0, -1, 0)), fwd, isFront ? 0.85f : 0.0f), V3(0, -1, 0));
    Vec3 fDir = v3_nrm(v3_lerp(footFwd0, shinDir, liftW * 0.8f), footFwd0);
    fDir = v3_nrm(v3_lerp(fDir, V3(0, -1, -0.25f), curl * 0.75f), footFwd0);
    Vec3 footLocal = v3_add(pawLocal, fDir, 1.8f);
    footLocal.y -= 0.2f;
    rig->legs[li].hip = rf_pt(&rig->F, hipLocal);
    rig->legs[li].knee = rf_pt(&rig->F, kneeLocal);
    rig->legs[li].paw = rf_pt(&rig->F, pawLocal);
    rig->legs[li].foot = rf_pt(&rig->F, footLocal);
    rig->legs[li].dir = fDir;
    rig->legs[li].side = side;
    rig->legs[li].front = isFront;
  }

  /* Tail */
  int tN = b->tailN;
  float segLen = b->tailLen / (float)tN;
  for (int i = 0; i <= tN; i++)
    rig->tailR[i] = mixf(b->tailR0, b->tailR1, powf((float)i / tN, 0.9f));
  Vec3 tDir = V3(-fwd.x * cosf(pose->tail.lift), sinf(pose->tail.lift), -fwd.z * cosf(pose->tail.lift));
  Vec3 tUp  = V3( fwd.x * sinf(pose->tail.lift), cosf(pose->tail.lift),  fwd.z * sinf(pose->tail.lift));
  tDir = rf_dir(&rig->F, v3_rot_axis(tDir, V3(0, 1, 0), -pose->tail.side));
  tUp  = rf_dir(&rig->F, v3_rot_axis(tUp,  V3(0, 1, 0), -pose->tail.side));
  Vec3 tBase = v3_add(v3_add(v3_add(pel, spineDir, -8.8f - upFactor), fwd, -3.0f - 6.5f * upFactor), back, 3.0f * (1.0f - upFactor));
  rig->tail[0] = rf_pt(&rig->F, tBase);
  float gnd = clampf(pose->tail.ground, 0.0f, 1.0f);
  if (gnd > 0.0f && rig->tail[0].y < pose->root.y + rig->tailR[0])
    rig->tail[0].y = pose->root.y + rig->tailR[0];

  float prevWave = 0.0f;
  for (int i = 1; i <= tN; i++) {
    float u = (float)i / tN;
    Vec3 right = v3_cross(tUp, tDir);
    float w = pose->tail.wave * sinf(pose->tail.phase - 3.4f * u) * (0.15f + 0.85f * u);
    float dSide = pose->tail.curlSide / tN + (w - prevWave);
    float dUp = pose->tail.curlUp / tN;
    prevWave = w;
    Vec3 sDir = v3_nrm(v3_add(tDir, right, -tanf(clampf(dSide, -1.1f, 1.1f))), tDir);
    Vec3 nextDir = v3_nrm(v3_add(v3_scale(sDir, cosf(dUp)), tUp, sinf(dUp)), sDir);
    tUp = v3_nrm(v3_add(tUp, sDir, -sinf(dUp) / maxf(0.25f, cosf(dUp))), V3(0, 1, 0));
    tDir = nextDir;
    tUp = v3_nrm(v3_add(tUp, tDir, -v3_dot(tUp, tDir)), V3(0, 1, 0));
    Vec3 prev = rig->tail[i - 1];
    Vec3 nxt = v3_add(prev, tDir, segLen);
    float minH = pose->root.y + rig->tailR[i];
    if (gnd > 0.0f && nxt.y < minH) {
      float dy = clampf(minH - prev.y, -segLen, segLen);
      float horiz = sqrtf(maxf(0.05f, segLen * segLen - dy * dy));
      float hl = hypot2f(tDir.x, tDir.z); if (hl < 1e-6f) hl = 1.0f;
      nxt = V3(prev.x + (tDir.x / hl) * horiz, minH, prev.z + (tDir.z / hl) * horiz);
      tDir = v3_nrm(v3_sub(nxt, prev), V3(0, 0, -1));
      tUp = v3_nrm(v3_add(tUp, tDir, -v3_dot(tUp, tDir)), V3(0, 1, 0));
    }
    rig->tail[i] = nxt;
  }
  rig->tailCount = tN + 1;

  /* Ears */
  float grav[3];
  head_local_gravity(pose, grav);
  float floorLocal = maxf((headPos.y - pose->root.y) / hs, 18.0f);
  if (b->earType == EAR_FLOPPY) {
    rig->earLCount = build_floppy_ear( 1, pose->earL.pitch, pose->earL.splay, b, grav, floorLocal, rig->earL);
    rig->earRCount = build_floppy_ear(-1, pose->earR.pitch, pose->earR.splay, b, grav, floorLocal, rig->earR);
  } else if (b->earType == EAR_TIPPED) {
    rig->earLCount = build_tipped_ear( 1, pose->earL.pitch, pose->earL.splay, b, rig->earL);
    rig->earRCount = build_tipped_ear(-1, pose->earR.pitch, pose->earR.splay, b, rig->earR);
  } else {
    rig->earLCount = build_upright_ear( 1, pose->earL.pitch, pose->earL.splay, b, rig->earL);
    rig->earRCount = build_upright_ear(-1, pose->earR.pitch, pose->earR.splay, b, rig->earR);
  }
  rig->earLTip = rig_hp(rig, rig->earL[0].x, rig->earL[0].y, rig->earL[0].z);
  rig->earRTip = rig_hp(rig, rig->earR[0].x, rig->earR[0].y, rig->earR[0].z);
}

/* ============================================================================
 * 4. Ellipsoid Covariance Projection + Analytical Z-Buffer + 2D SDF + Marching Squares
 * ============================================================================ */
#define MAX_E    180
#define N_DIR    36
#define ELL_N    24
#define MAX_GRID 26000
#define MAX_LOOPS 32
#define MAX_POLY  1024

enum { PART_BODY = 0, PART_TAIL = 5, PART_SKULL = 6, PART_EARL = 7, PART_EARR = 8 };

typedef struct { int part, a, b, rim; } PartChain;

static bool s_tables_init = false;
static float DIR_X[N_DIR], DIR_Y[N_DIR];
static float ELL_C[ELL_N], ELL_S[ELL_N];

static uint8_t ePart[MAX_E];
static float eWorldY[MAX_E], eX[MAX_E], eY[MAX_E], eD[MAX_E];
static float eA[MAX_E], eB[MAX_E], eC[MAX_E];
static float eInvA[MAX_E], eInvB[MAX_E], eInvC[MAX_E];
static float eKU[MAX_E], eKV[MAX_E], eCondD[MAX_E], eRadSq[MAX_E], eMeanR[MAX_E];
static float shX[MAX_E], shZ[MAX_E], shA[MAX_E], shB[MAX_E], shC[MAX_E], shMinR[MAX_E];
static float supX[MAX_E * N_DIR], supY[MAX_E * N_DIR], supH[MAX_E * N_DIR], supE[MAX_E * N_DIR];
static float capH[N_DIR];
static int eCount = 0;
static PartChain chains[32];
static int chainCount = 0;

static int gW = 0, gH = 0;
static float gX0 = 0.0f, gY0 = 0.0f, gStep = 1.25f;
static float partGrid[9][MAX_GRID];
static float totalGrid[MAX_GRID], sharpGrid[MAX_GRID], tmpGrid[MAX_GRID];
static int32_t msNext[MAX_GRID * 2];

typedef struct {
  int count;
  int len[MAX_LOOPS];
  float x[MAX_LOOPS][MAX_POLY];
  float y[MAX_LOOPS][MAX_POLY];
} ContourSet;

static ContourSet s_outline_loops, s_body_loops, s_rim_loops;
static float s_tmp_poly_x[MAX_POLY], s_tmp_poly_y[MAX_POLY];

static void init_trig_tables(void) {
  if (s_tables_init) return;
  for (int i = 0; i < N_DIR; i++) {
    float a = ((float)i / N_DIR) * TAU_F;
    DIR_X[i] = cosf(a); DIR_Y[i] = sinf(a);
  }
  for (int i = 0; i < ELL_N; i++) {
    float a = ((float)i / ELL_N) * TAU_F;
    ELL_C[i] = cosf(a); ELL_S[i] = sinf(a);
  }
  s_tables_init = true;
}

static int push_ellipsoid(int part, Vec3 center, float sxx, float sxy, float sxz,
                          float syy, float syz, float szz, bool hasGround, float groundY) {
  if (eCount >= MAX_E) return MAX_E - 1;
  int id = eCount++;
  if (hasGround) {
    float hy = sqrtf(maxf(1e-6f, syy)), h = center.y - groundY;
    if (h < hy) {
      float u = maxf(0.32f, h / hy), m = powf(u, -0.22f);
      sxy *= u * m; syz *= u * m; syy *= u * u;
      sxx *= m * m; sxz *= m * m; szz *= m * m;
    }
  }
  ePart[id] = (uint8_t)part;
  eWorldY[id] = center.y;
  eX[id] = center.x;
  eY[id] = center.z * SIN_E - center.y * COS_E;
  eD[id] = center.z * COS_E + center.y * SIN_E;

  float a = sxx;
  float b = sxz * SIN_E - sxy * COS_E;
  float c = szz * SIN_E * SIN_E - 2.0f * syz * SIN_E * COS_E + syy * COS_E * COS_E;
  float t = sxz * COS_E + sxy * SIN_E;
  float r = szz * SIN_E * COS_E + syz * (SIN_E * SIN_E - COS_E * COS_E) - syy * SIN_E * COS_E;
  float dd = szz * COS_E * COS_E + 2.0f * syz * SIN_E * COS_E + syy * SIN_E * SIN_E;
  eA[id] = a; eB[id] = b; eC[id] = c;
  float det = maxf(a * c - b * b, 1e-6f);
  eInvA[id] = c / det; eInvB[id] = -b / det; eInvC[id] = a / det;
  eKU[id] = eInvA[id] * t + eInvB[id] * r;
  eKV[id] = eInvB[id] * t + eInvC[id] * r;
  eCondD[id] = maxf(0.0f, dd - (eKU[id] * t + eKV[id] * r));
  eRadSq[id] = a + c;
  eMeanR[id] = sqrtf((a + c) * 0.5f);

  float kL = 0.34f, kP = 0.13f, damp = 34.0f, att = expf(-maxf(0.0f, center.y) / damp);
  float lx = kL * att, lz = kP * att, drop = damp * (1.0f - att);
  shX[id] = center.x + kL * drop;
  shZ[id] = center.z + kP * drop;
  shA[id] = sxx + 2.0f * lx * sxy + lx * lx * syy;
  shB[id] = sxz + lx * syz + lz * sxy + lx * lz * syy;
  shC[id] = szz + 2.0f * lz * syz + lz * lz * syy;
  float avg = (shA[id] + shC[id]) * 0.5f, spread = hypot2f((shA[id] - shC[id]) * 0.5f, shB[id]);
  shMinR[id] = sqrtf(maxf(0.0f, part >= PART_EARL ? avg + spread : avg - spread));
  return id;
}

static int push_axes_ellipsoid(int part, Vec3 center, Vec3 ax, Vec3 ay, Vec3 az,
                               float rx, float ry, float rz, bool hasGround, float groundY) {
  float r0 = rx * rx, r1 = ry * ry, r2 = rz * rz;
  return push_ellipsoid(
    part, center,
    ax.x * ax.x * r0 + ay.x * ay.x * r1 + az.x * az.x * r2,
    ax.x * ax.y * r0 + ay.x * ay.y * r1 + az.x * az.y * r2,
    ax.x * ax.z * r0 + ay.x * ay.z * r1 + az.x * az.z * r2,
    ax.y * ax.y * r0 + ay.y * ay.y * r1 + az.y * az.y * r2,
    ax.y * ax.z * r0 + ay.y * ay.z * r1 + az.y * az.z * r2,
    ax.z * ax.z * r0 + ay.z * ay.z * r1 + az.z * az.z * r2,
    hasGround, groundY
  );
}

static HeadEllSpec jaw_ellipsoid_spec(const DogPose *pose, const BreedCfg *b) {
  float open = clampf(pose->mouth.open, 0.0f, 1.1f);
  float ang = 0.92f * open, ca = cosf(ang), sa = sinf(ang);
  HeadEllSpec s = { 0.0f, b->jawHy + b->jawY * ca - b->jawZ * sa,
                    b->jawHz + b->jawY * sa + b->jawZ * ca, { b->jawR, 3.6f, 5.2f } };
  return s;
}

static void tongue_ellipsoid_specs(const DogPose *pose, const HeadEllSpec *jaw,
                                   double time_sec, HeadEllSpec out[3]) {
  float open = clampf(pose->mouth.open, 0.0f, 1.1f);
  float pant = clampf(pose->mouth.pant, 0.0f, 1.0f);
  float wag = pant * sinf((float)(time_sec * 14.0)) * 1.0f;
  float drop = mixf(1.0f, 5.0f, pant) * smoothf(open, 0.15f, 0.5f);
  out[0] = (HeadEllSpec){ wag * 0.3f, jaw->y + 1.8f, jaw->z - 2.4f, {4.2f, 2.0f, 3.6f} };
  out[1] = (HeadEllSpec){ wag * 0.7f, jaw->y + 0.8f - drop * 0.2f, jaw->z + 3.2f, {4.3f, 1.9f, 2.6f} };
  out[2] = (HeadEllSpec){ wag,        jaw->y - 1.2f - drop, jaw->z + 3.8f + drop * 0.25f, {3.9f, 2.4f, 1.8f} };
}

static void add_chain(int part, int start, int rim) {
  if (chainCount < 32) {
    chains[chainCount].part = part;
    chains[chainCount].a = start;
    chains[chainCount].b = eCount - 1;
    chains[chainCount].rim = rim;
    chainCount++;
  }
}

static void build_ellipsoids(const DogRigSolved *rig, const DogPose *pose, const BreedCfg *b, double time_sec) {
  eCount = 0; chainCount = 0;
  float groundY = pose->root.y;
  Vec3 bx = rf_vec(&rig->F, V3(1, 0, 0));
  Vec3 by = rf_vec(&rig->F, V3(0, 1, 0));
  Vec3 bz = rf_vec(&rig->F, V3(0, 0, 1));

  float up = rig->up;
  float stretchFix = clampf(powf(28.0f / maxf(rig->sl, 8.0f), 0.25f), 0.93f, 1.12f);
  float rPel  = mixf(b->bPelvis[0], b->bPelvis[1], up) * stretchFix;
  float rMid  = mixf(b->bMid[0],    b->bMid[1],    up) * stretchFix;
  float rCh   = mixf(b->bChest[0],  b->bChest[1],  up) * stretchFix;
  float rNeck = mixf(b->bNeck[0],   b->bNeck[1],   up);

  int start = eCount;
  for (int i = 0; i <= 6; i++) {
    float u = (float)i / 6.0f;
    float r = (1.0f - u) * (1.0f - u) * rPel + 2.0f * u * (1.0f - u) * rMid + u * u * rCh;
    push_axes_ellipsoid(PART_BODY, v3_bezier(rig->pelvis, rig->mid, rig->chest, u), bx, by, bz, r, r, r, true, groundY);
  }
  for (int i = 1; i <= 3; i++) {
    float u = (float)i / 3.0f;
    float r = mixf(rCh, rNeck, sqrtf(u));
    push_axes_ellipsoid(PART_BODY, v3_bezier(rig->chest, rig->neckCtl, rig->head, u), bx, by, bz, r, r, r, true, groundY);
  }
  add_chain(PART_BODY, start, 0);

  for (int idx = 0; idx < 4; idx++) {
    const SolvedLeg *L = &rig->legs[idx];
    Vec3 anchor = v3_lerp(L->hip, L->front ? rig->chest : rig->pelvis, 0.22f);
    Vec3 ctl = V3(L->knee.x * 1.7f - (L->hip.x + L->paw.x) * 0.35f,
                  L->knee.y * 1.7f - (L->hip.y + L->paw.y) * 0.35f,
                  L->knee.z * 1.7f - (L->hip.z + L->paw.z) * 0.35f);
    float r0 = L->front ? b->bFront[0] : mixf(b->bBack[0][0], b->bBack[0][1], up);
    float r1 = L->front ? b->bFront[1] : mixf(b->bBack[1][0], b->bBack[1][1], up);
    start = eCount;
    for (int i = 0; i <= 4; i++) {
      float u = (float)i / 4.0f;
      float r = (1.0f - u) * (1.0f - u) * r0 + 2.0f * u * (1.0f - u) * r1 + u * u * b->bPaw;
      push_axes_ellipsoid(1 + idx, v3_bezier(anchor, ctl, L->paw, u), bx, by, bz, r, r, r, true, groundY);
    }
    Vec3 fFwd = rf_vec(&rig->F, L->dir);
    Vec3 sideN = v3_nrm(v3_cross(V3(0, 1, 0), L->dir), V3(1, 0, 0));
    push_axes_ellipsoid(1 + idx, L->foot, rf_vec(&rig->F, sideN), rf_vec(&rig->F, v3_cross(L->dir, sideN)), fFwd,
                        b->bFoot[2], b->bFoot[0], b->bFoot[1], true, groundY);
    add_chain(1 + idx, start, 1);
  }

  start = eCount;
  for (int i = 0; i < rig->tailCount; i++)
    push_axes_ellipsoid(PART_TAIL, rig->tail[i], bx, by, bz, rig->tailR[i], rig->tailR[i], rig->tailR[i], false, 0.0f);
  add_chain(PART_TAIL, start, 1);

  start = eCount;
  push_axes_ellipsoid(PART_SKULL, rig->head, rig->hx, rig->hy, rig->hz, b->skull[0], b->skull[1], b->skull[2], false, 0.0f);
  add_chain(PART_SKULL, start, 2);

  start = eCount;
  for (int i = 0; i < 3; i++) {
    const HeadEllSpec *m = &b->muzzle[i];
    push_axes_ellipsoid(PART_SKULL, rig_hp(rig, m->x, m->y, m->z), rig->hx, rig->hy, rig->hz, m->r[0], m->r[1], m->r[2], false, 0.0f);
  }
  add_chain(PART_SKULL, start, 0);

  start = eCount;
  push_axes_ellipsoid(PART_SKULL, rig_hp(rig, b->muzzle[2].x, b->muzzle[2].y, b->muzzle[2].z),
                      rig->hx, rig->hy, rig->hz, b->muzzle[2].r[0], b->muzzle[2].r[1], b->muzzle[2].r[2], false, 0.0f);
  push_axes_ellipsoid(PART_SKULL, rig_hp(rig, b->nose.x, b->nose.y, b->nose.z),
                      rig->hx, rig->hy, rig->hz, b->nose.r[0], b->nose.r[1], b->nose.r[2], false, 0.0f);
  add_chain(PART_SKULL, start, 0);

  if (pose->mouth.open > 0.04f) {
    HeadEllSpec jaw = jaw_ellipsoid_spec(pose, b);
    const HeadEllSpec *midM = &b->muzzle[1];
    start = eCount;
    push_axes_ellipsoid(PART_SKULL, rig_hp(rig, midM->x, midM->y, midM->z), rig->hx, rig->hy, rig->hz,
                        midM->r[0] * 0.9f, midM->r[1] * 0.85f, midM->r[2] * 0.85f, false, 0.0f);
    push_axes_ellipsoid(PART_SKULL, rig_hp(rig, jaw.x, jaw.y, jaw.z), rig->hx, rig->hy, rig->hz,
                        jaw.r[0], jaw.r[1], jaw.r[2], false, 0.0f);
    add_chain(PART_SKULL, start, 0);
    if (pose->mouth.open > 0.15f) {
      HeadEllSpec tg[3];
      tongue_ellipsoid_specs(pose, &jaw, time_sec, tg);
      start = eCount;
      for (int i = 1; i < 3; i++)
        push_axes_ellipsoid(PART_SKULL, rig_hp(rig, tg[i].x, tg[i].y, tg[i].z), rig->hx, rig->hy, rig->hz,
                            tg[i].r[0], tg[i].r[1], tg[i].r[2], false, 0.0f);
      add_chain(PART_SKULL, start, 0);
    }
  }

  for (int ei = 0; ei < 2; ei++) {
    int part = ei == 0 ? PART_EARL : PART_EARR;
    const EarSeg *segs = ei == 0 ? rig->earL : rig->earR;
    int cnt = ei == 0 ? rig->earLCount : rig->earRCount;
    start = eCount;
    for (int i = 0; i < cnt; i++) {
      const EarSeg *s = &segs[i];
      float ca = cosf(s->a), sa = sinf(s->a), cb = cosf(s->b), sb = sinf(s->b);
      Vec3 eax = V3(rig->hx.x * cb + rig->hy.x * sb,
                    rig->hx.y * cb + rig->hy.y * sb,
                    rig->hx.z * cb + rig->hy.z * sb);
      Vec3 eay = V3(rig->hx.x * (-ca * sb) + rig->hy.x * (ca * cb) + rig->hz.x * sa,
                    rig->hx.y * (-ca * sb) + rig->hy.y * (ca * cb) + rig->hz.y * sa,
                    rig->hx.z * (-ca * sb) + rig->hy.z * (ca * cb) + rig->hz.z * sa);
      Vec3 eaz = V3(rig->hx.x * (sa * sb) + rig->hy.x * (-sa * cb) + rig->hz.x * ca,
                    rig->hx.y * (sa * sb) + rig->hy.y * (-sa * cb) + rig->hz.y * ca,
                    rig->hx.z * (sa * sb) + rig->hy.z * (-sa * cb) + rig->hz.z * ca);
      push_axes_ellipsoid(part, rig_hp(rig, s->x, s->y, s->z), eax, eay, eaz, s->hw, s->hh, s->th, false, 0.0f);
    }
    add_chain(part, start, 3);
    if (b->earType != EAR_FLOPPY) {
      start = eCount - 1;
      push_axes_ellipsoid(PART_SKULL, rig->head, rig->hx, rig->hy, rig->hz,
                          b->skull[0] * 0.99f, b->skull[1] * 0.99f, b->skull[2] * 0.99f, false, 0.0f);
      add_chain(part, start, 0);
    }
  }

  for (int i = 0; i < eCount; i++) {
    float a = eA[i], bb = eB[i], c = eC[i], cx = eX[i], cy = eY[i];
    int base = i * N_DIR;
    for (int d = 0; d < N_DIR; d++) {
      float ux = DIR_X[d], uy = DIR_Y[d], px = a * ux + bb * uy, py = bb * ux + c * uy;
      float r = sqrtf(maxf(1e-8f, px * ux + py * uy));
      supX[base + d] = cx + px / r;
      supY[base + d] = cy + py / r;
      supH[base + d] = cx * ux + cy * uy + r;
    }
  }
}

static float depth_at(float u, float v, int excludeMask) {
  float best = -1e9f;
  for (int i = 0; i < eCount; i++) {
    if ((excludeMask >> ePart[i]) & 1) continue;
    float du = u - eX[i], dv = v - eY[i];
    if (du * du + dv * dv > eRadSq[i]) continue;
    float inside = 1.0f - (du * du * eInvA[i] + 2.0f * du * dv * eInvB[i] + dv * dv * eInvC[i]);
    if (inside <= 0.0f) continue;
    float d = eD[i] + eKU[i] * du + eKV[i] * dv + sqrtf(inside * eCondD[i]);
    if (d > best) best = d;
  }
  return best;
}

#define SDF_PAD 8.0f
#define SDF_FAR 30.0f

static void alloc_grid(float step) {
  float minX = 1e9f, minY = 1e9f, maxX = -1e9f, maxY = -1e9f;
  for (int i = 0; i < eCount; i++) {
    float rx = sqrtf(maxf(0.0f, eA[i])), ry = sqrtf(maxf(0.0f, eC[i]));
    minX = minf(minX, eX[i] - rx); maxX = maxf(maxX, eX[i] + rx);
    minY = minf(minY, eY[i] - ry); maxY = maxf(maxY, eY[i] + ry);
  }
  gStep = step;
  for (;;) {
    gX0 = floorf((minX - SDF_PAD) / gStep) * gStep;
    gY0 = floorf((minY - SDF_PAD) / gStep) * gStep;
    gW = (int)ceilf((maxX + SDF_PAD - gX0) / gStep) + 1;
    gH = (int)ceilf((maxY + SDF_PAD - gY0) / gStep) + 1;
    if (gW * gH <= MAX_GRID) break;
    gStep *= 1.15f;
  }
}

static void splat_capsule(float *grid, int idA, int idB, float sminK) {
  int oA = idA * N_DIR, oB = idB * N_DIR;
  for (int d = 0; d < N_DIR; d++) capH[d] = maxf(supH[oA + d], supH[oB + d]);
  int c0 = (int)floorf((-capH[N_DIR >> 1] - SDF_PAD - gX0) / gStep); if (c0 < 0) c0 = 0;
  int c1 = (int)ceilf((capH[0] + SDF_PAD - gX0) / gStep); if (c1 > gW - 1) c1 = gW - 1;
  int r0 = (int)floorf((-capH[(N_DIR * 3) >> 2] - SDF_PAD - gY0) / gStep); if (r0 < 0) r0 = 0;
  int r1 = (int)ceilf((capH[N_DIR >> 2] + SDF_PAD - gY0) / gStep); if (r1 > gH - 1) r1 = gH - 1;
  float mx = (eX[idA] + eX[idB]) * 0.5f, my = (eY[idA] + eY[idB]) * 0.5f;
  float boundR = maxf(sqrtf(maxf(eA[idA], eC[idA]) + fabsf(eB[idA])),
                      sqrtf(maxf(eA[idB], eC[idB]) + fabsf(eB[idB]))) +
                 hypot2f(eX[idA] - eX[idB], eY[idA] - eY[idB]) * 0.5f;

  for (int r = r0; r <= r1; r++) {
    float py = gY0 + r * gStep, dy2 = (py - my) * (py - my);
    for (int c = c0; c <= c1; c++) {
      float px = gX0 + c * gStep;
      int idx = r * gW + c;
      float cur = grid[idx];
      if (cur < -7.0f) continue;
      float lim = boundR + minf(cur + sminK, SDF_PAD);
      if (lim < 0.0f || (px - mx) * (px - mx) + dy2 > lim * lim) continue;
      float bestH = -1e9f; int bestD = 0;
      for (int d = 0; d < N_DIR; d += 6) {
        float val = px * DIR_X[d] + py * DIR_Y[d] - capH[d];
        if (val > bestH) { bestH = val; bestD = d; }
      }
      if (bestH > cur + sminK + 4.0f || bestH > SDF_PAD + 4.0f) continue;
      int dPlus = (bestD + 1) % N_DIR, dMinus = (bestD + N_DIR - 1) % N_DIR;
      float vPlus = px * DIR_X[dPlus] + py * DIR_Y[dPlus] - capH[dPlus];
      float vMinus = px * DIR_X[dMinus] + py * DIR_Y[dMinus] - capH[dMinus];
      if (vPlus > bestH) {
        while (vPlus > bestH) {
          vMinus = bestH; bestH = vPlus; bestD = dPlus; dPlus = (bestD + 1) % N_DIR;
          vPlus = px * DIR_X[dPlus] + py * DIR_Y[dPlus] - capH[dPlus];
        }
      } else {
        while (vMinus > bestH) {
          vPlus = bestH; bestH = vMinus; bestD = dMinus; dMinus = (bestD + N_DIR - 1) % N_DIR;
          vMinus = px * DIR_X[dMinus] + py * DIR_Y[dMinus] - capH[dMinus];
        }
      }
      float denom = 2.0f * bestH - vMinus - vPlus;
      if (denom > 1e-6f) bestH += ((vPlus - vMinus) * (vPlus - vMinus)) / (8.0f * denom);
      if (sminK > 0.0f) {
        float h = maxf(sminK - fabsf(bestH - cur), 0.0f) / sminK;
        grid[idx] = minf(bestH, cur) - h * h * sminK * 0.25f;
      } else if (bestH < cur) {
        grid[idx] = bestH;
      }
    }
  }
}

static void blur_grid(float *grid, int iters, int x0, int y0, int x1, int y1) {
  for (int it = 0; it < iters; it++) {
    for (int y = y0; y <= y1; y++) {
      int row = y * gW;
      tmpGrid[row + x0] = grid[row + x0];
      tmpGrid[row + x1] = grid[row + x1];
      for (int x = x0 + 1; x < x1; x++)
        tmpGrid[row + x] = (grid[row + x - 1] + 2.0f * grid[row + x] + grid[row + x + 1]) * 0.25f;
    }
    for (int y = y0 + 1; y < y1; y++) {
      int row = y * gW;
      for (int x = x0; x <= x1; x++)
        grid[row + x] = (tmpGrid[row - gW + x] + 2.0f * tmpGrid[row + x] + tmpGrid[row + gW + x]) * 0.25f;
    }
  }
}

static void part_box(int part, int box[4]) {
  float minX = 1e9f, minY = 1e9f, maxX = -1e9f, maxY = -1e9f;
  for (int i = 0; i < eCount; i++) {
    if (ePart[i] == part || (part >= PART_EARL && ePart[i] == PART_SKULL)) {
      float pad = eMeanR[i] * 1.5f + 4.0f;
      minX = minf(minX, eX[i] - pad); maxX = maxf(maxX, eX[i] + pad);
      minY = minf(minY, eY[i] - pad); maxY = maxf(maxY, eY[i] + pad);
    }
  }
  int x0 = (int)floorf((minX - gX0) / gStep); if (x0 < 0) x0 = 0;
  int y0 = (int)floorf((minY - gY0) / gStep); if (y0 < 0) y0 = 0;
  int x1 = (int)ceilf((maxX - gX0) / gStep);  if (x1 > gW - 1) x1 = gW - 1;
  int y1 = (int)ceilf((maxY - gY0) / gStep);  if (y1 > gH - 1) y1 = gH - 1;
  box[0] = x0; box[1] = y0; box[2] = x1; box[3] = y1;
}

static inline float smin_f(float a, float b, float k) {
  float h = maxf(k - fabsf(a - b), 0.0f);
  return minf(a, b) - (h * h) / (4.0f * k);
}

static void build_sdf(const DogRigSolved *rig, const BreedCfg *b) {
  alloc_grid(1.25f);
  int sz = gW * gH;
  uint8_t used[9] = {0};
  for (int ci = 0; ci < chainCount; ci++) {
    const PartChain *ch = &chains[ci];
    float *g = partGrid[ch->part];
    if (!used[ch->part]) {
      used[ch->part] = 1;
      for (int i = 0; i < sz; i++) g[i] = SDF_FAR;
    }
    int end = ch->b > ch->a + 1 ? ch->b : ch->a + 1;
    bool isLeg = (ch->rim == 1 && ch->part != PART_TAIL);
    for (int i = ch->a; i < end; i++) {
      int j = i + 1 < ch->b ? i + 1 : ch->b;
      splat_capsule(g, i, j, (isLeg && i == end - 1) ? 2.4f : 0.0f);
    }
  }
  for (int p = 1; p <= 4; p++) {
    if (used[p]) {
      int box[4]; part_box(p, box);
      blur_grid(partGrid[p], 1, box[0], box[1], box[2], box[3]);
    }
  }
  float earK = b->earType == EAR_UPRIGHT ? 2.2f : 2.8f;
  for (int i = 0; i < sz; i++) {
    float body = partGrid[PART_BODY][i];
    float d = smin_f(body, partGrid[PART_SKULL][i], 4.0f);
    for (int leg = 1; leg <= 4; leg++) {
      float ld = smin_f(body, partGrid[leg][i], 4.2f);
      if (ld < d) d = ld;
    }
    totalGrid[i] = minf(d, smin_f(partGrid[PART_SKULL][i],
                                  minf(partGrid[PART_EARL][i], partGrid[PART_EARR][i]), earK));
  }
  memcpy(sharpGrid, totalGrid, (size_t)sz * sizeof(float));
  blur_grid(totalGrid, 2, 0, 0, gW - 1, gH - 1);

  Proj2 tipL = project_pt(rig->earLTip), tipR = project_pt(rig->earRTip);
  bool protectTip = (b->earType != EAR_FLOPPY);
  for (int y = 0, idx = 0; y < gH; y++) {
    float py = gY0 + y * gStep;
    for (int x = 0; x < gW; x++, idx++) {
      if (protectTip) {
        float px = gX0 + x * gStep;
        float d2 = minf((px - tipL.x) * (px - tipL.x) + (py - tipL.y) * (py - tipL.y),
                        (px - tipR.x) * (px - tipR.x) + (py - tipR.y) * (py - tipR.y));
        if (d2 < 144.0f)
          totalGrid[idx] = mixf(sharpGrid[idx], totalGrid[idx], smoothf(sqrtf(d2), 4.0f, 12.0f));
      }
      totalGrid[idx] = smin_f(totalGrid[idx], partGrid[PART_TAIL][idx], 4.5f);
    }
  }
  blur_grid(totalGrid, 1, 0, 0, gW - 1, gH - 1);
}

static void extract_contours(const float *grid, float iso, int smoothIters,
                             int x0, int y0, int x1, int y1, ContourSet *out) {
  int sz = gW * gH;
  for (int i = 0; i < sz * 2; i++) msNext[i] = -1;
  for (int y = y0; y < y1; y++) {
    for (int h = y * gW + x0, end = y * gW + x1; h < end; h++) {
      int mask = (grid[h] < iso ? 1 : 0) | (grid[h + 1] < iso ? 2 : 0) |
                 (grid[h + gW + 1] < iso ? 4 : 0) | (grid[h + gW] < iso ? 8 : 0);
      if (mask == 0 || mask == 15) continue;
      int top = h * 2, right = (h + 1) * 2 + 1, bottom = (h + gW) * 2, left = h * 2 + 1;
      switch (mask) {
        case 1:  msNext[left] = top; break;
        case 2:  msNext[top] = right; break;
        case 3:  msNext[left] = right; break;
        case 4:  msNext[right] = bottom; break;
        case 5:  msNext[left] = top; msNext[right] = bottom; break;
        case 6:  msNext[top] = bottom; break;
        case 7:  msNext[left] = bottom; break;
        case 8:  msNext[bottom] = left; break;
        case 9:  msNext[bottom] = top; break;
        case 10: msNext[top] = right; msNext[bottom] = left; break;
        case 11: msNext[bottom] = right; break;
        case 12: msNext[right] = left; break;
        case 13: msNext[right] = top; break;
        case 14: msNext[top] = left; break;
      }
    }
  }
  out->count = 0;
  int eStart = y0 * gW * 2;
  int eEnd = ((y1 + 1) * gW < sz ? (y1 + 1) * gW : sz) * 2;
  for (int e = eStart; e < eEnd; e++) {
    if (msNext[e] < 0) continue;
    int n = 0;
    for (int cur = e; cur >= 0 && msNext[cur] >= 0; ) {
      int h = cur >> 1, isV = cur & 1;
      float v0 = grid[h], v1 = grid[isV ? h + gW : h + 1];
      float denom = v1 - v0;
      float frac = fabsf(denom) > 1e-8f ? clampf((iso - v0) / denom, 0.0f, 1.0f) : 0.5f;
      int ix = h % gW, iy = (h - ix) / gW;
      if (n < MAX_POLY) {
        s_tmp_poly_x[n] = gX0 + (ix + (isV ? 0.0f : frac)) * gStep;
        s_tmp_poly_y[n] = gY0 + (iy + (isV ? frac : 0.0f)) * gStep;
        n++;
      }
      int nxt = msNext[cur]; msNext[cur] = -1; cur = nxt;
    }
    if (n < 6 || out->count >= MAX_LOOPS) continue;
    int li = out->count++;
    out->len[li] = n;
    memcpy(out->x[li], s_tmp_poly_x, (size_t)n * sizeof(float));
    memcpy(out->y[li], s_tmp_poly_y, (size_t)n * sizeof(float));
    for (int it = 0; it < smoothIters; it++) {
      for (int i = 0; i < n; i++) {
        int im = (i - 1 + n) % n, ip = (i + 1) % n;
        s_tmp_poly_x[i] = (out->x[li][im] + 2.0f * out->x[li][i] + out->x[li][ip]) * 0.25f;
        s_tmp_poly_y[i] = (out->y[li][im] + 2.0f * out->y[li][i] + out->y[li][ip]) * 0.25f;
      }
      memcpy(out->x[li], s_tmp_poly_x, (size_t)n * sizeof(float));
      memcpy(out->y[li], s_tmp_poly_y, (size_t)n * sizeof(float));
    }
  }
}

static void trace_smooth_loops(DogCanvas *c, const ContourSet *loops) {
  c->begin_path(c);
  for (int li = 0; li < loops->count; li++) {
    int n = loops->len[li];
    const float *px = loops->x[li], *py = loops->y[li];
    c->move_to(c, (px[n - 1] + px[0]) * 0.5f, (py[n - 1] + py[0]) * 0.5f);
    for (int i = 0; i < n; i++) {
      int j = (i + 1) % n;
      c->quad_to(c, px[i], py[i], (px[i] + px[j]) * 0.5f, (py[i] + py[j]) * 0.5f);
    }
    c->close_path(c);
  }
}

/* ============================================================================
 * 5. Hulls, 3D Spherical Caps, Layered Markings, New Year Scarf & Hat, Eyes, Rim, FX
 * ============================================================================ */
typedef struct {
  float PX[ELL_N], PY[ELL_N], H[ELL_N];
} Hull2D;

static Hull2D project_head_ellipsoid(const DogRigSolved *rig, float sx, float sy, float sz,
                                     float rx, float ry, float rz, float a, float bb, float inflate) {
  Proj2 c2d = project_pt(rig_hp(rig, sx, sy, sz));
  float ca = cosf(a), sa = sinf(a), cb = cosf(bb), sb = sinf(bb);
  float axes[3][4] = {
    { cb, sb, 0.0f, rx },
    { -ca * sb, ca * cb, sa, ry },
    { sa * sb, -sa * cb, ca, rz }
  };
  float sxx = 0.0f, sxy = 0.0f, syy = 0.0f;
  for (int k = 0; k < 3; k++) {
    float lx = axes[k][0], ly = axes[k][1], lz = axes[k][2], r = axes[k][3];
    float wx = rig->hx.x * lx + rig->hy.x * ly + rig->hz.x * lz;
    float wy = rig->hx.y * lx + rig->hy.y * ly + rig->hz.y * lz;
    float wz = rig->hx.z * lx + rig->hy.z * ly + rig->hz.z * lz;
    float px = wx * r, py = (wz * SIN_E - wy * COS_E) * r;
    sxx += px * px; sxy += px * py; syy += py * py;
  }
  Hull2D h;
  for (int i = 0; i < ELL_N; i++) {
    float ux = ELL_C[i], uy = ELL_S[i], qx = sxx * ux + sxy * uy, qy = sxy * ux + syy * uy;
    float d = sqrtf(maxf(1e-12f, qx * ux + qy * uy));
    float x = c2d.x + qx / d + inflate * ux, y = c2d.y + qy / d + inflate * uy;
    h.PX[i] = x; h.PY[i] = y; h.H[i] = x * ux + y * uy;
  }
  return h;
}

static Hull2D project_world_circle(Vec3 pt, float r) {
  Proj2 q = project_pt(pt);
  Hull2D h;
  for (int i = 0; i < ELL_N; i++) {
    float x = q.x + r * ELL_C[i], y = q.y + r * ELL_S[i];
    h.PX[i] = x; h.PY[i] = y; h.H[i] = x * ELL_C[i] + y * ELL_S[i];
  }
  return h;
}

static void append_hull_chain_subpath(DogCanvas *c, const Hull2D *list, int count) {
  int segs = count > 1 ? count - 1 : 1;
  for (int i = 0; i < segs; i++) {
    const Hull2D *A = &list[i];
    const Hull2D *B = (i + 1 < count) ? &list[i + 1] : A;
    const Hull2D *pick = (A->H[ELL_N - 1] >= B->H[ELL_N - 1]) ? A : B;
    float gx = pick->PX[ELL_N - 1], gy = pick->PY[ELL_N - 1];
    for (int k = 0; k <= ELL_N; k++) {
      int j = k % ELL_N;
      const Hull2D *P = (A->H[j] >= B->H[j]) ? A : B;
      float nx = P->PX[j], ny = P->PY[j];
      if (k == 0) c->move_to(c, (gx + nx) * 0.5f, (gy + ny) * 0.5f);
      else c->quad_to(c, gx, gy, (gx + nx) * 0.5f, (gy + ny) * 0.5f);
      gx = nx; gy = ny;
    }
    c->close_path(c);
  }
}

static void fill_hull_chain(DogCanvas *c, DogColor color, const Hull2D *list, int count) {
  c->begin_path(c);
  append_hull_chain_subpath(c, list, count);
  c->fill(c, color);
}

/* Analytical 3D spherical cap clipping */
typedef struct {
  Vec3 q, e1, e2;
  Proj2 sc, pax, pay, paz;
} EllFrame;

static EllFrame make_ellipsoid_frame(Vec3 center, Vec3 ax, Vec3 ay, Vec3 az) {
  Vec3 viewW = V3(0.0f, SIN_E, COS_E);
  Vec3 q = v3_nrm(V3(v3_dot(ax, viewW) / maxf(1e-6f, v3_dot(ax, ax)),
                     v3_dot(ay, viewW) / maxf(1e-6f, v3_dot(ay, ay)),
                     v3_dot(az, viewW) / maxf(1e-6f, v3_dot(az, az))), V3(0, 0, 1));
  Vec3 ref = fabsf(q.y) < 0.9f ? V3(0, 1, 0) : V3(1, 0, 0);
  Vec3 e1 = v3_nrm(v3_cross(ref, q), V3(1, 0, 0));
  Vec3 e2 = v3_cross(q, e1);
  EllFrame f = { q, e1, e2, project_pt(center), project_pt(ax), project_pt(ay), project_pt(az) };
  return f;
}

static inline void ell_at(const EllFrame *f, float lx, float ly, float lz, float *ox, float *oy) {
  *ox = f->sc.x + f->pax.x * lx + f->pay.x * ly + f->paz.x * lz;
  *oy = f->sc.y + f->pax.y * lx + f->pay.y * ly + f->paz.y * lz;
}

static inline void ell_rim(const EllFrame *f, float ang, float *ox, float *oy) {
  float ca = cosf(ang), sa = sinf(ang);
  ell_at(f, f->e1.x * ca + f->e2.x * sa, f->e1.y * ca + f->e2.y * sa, f->e1.z * ca + f->e2.z * sa, ox, oy);
}

static void trace_closed_poly(DogCanvas *c, const float *px, const float *py, int n) {
  if (n < 3) return;
  c->move_to(c, (px[n - 1] + px[0]) * 0.5f, (py[n - 1] + py[0]) * 0.5f);
  for (int i = 0; i < n; i++) {
    int nxt = (i + 1) % n;
    c->quad_to(c, px[i], py[i], (px[i] + px[nxt]) * 0.5f, (py[i] + py[nxt]) * 0.5f);
  }
  c->close_path(c);
}

static void draw_spherical_cap(DogCanvas *c, const EllFrame *ell, float dx, float dy, float dz,
                               float angRadius, DogColor color, int segs) {
  Vec3 d = v3_nrm(V3(dx, dy, dz), V3(0, 0, 1));
  float cosR = cosf(angRadius), sinR = sqrtf(maxf(0.0f, 1.0f - cosR * cosR));
  Vec3 q = ell->q;
  float t = v3_dot(d, q);
  Vec3 qPerp = v3_sub(q, v3_scale(d, t));
  float vLen = v3_len(qPerp);
  Vec3 r = v3_nrm(qPerp, fabsf(d.y) < 0.9f ? v3_nrm(V3(d.z, 0, -d.x), V3(1, 0, 0)) : V3(1, 0, 0));
  Vec3 g = v3_cross(d, r);
  float C = vLen < 1e-5f ? (t > 0.0f ? -2.0f : 2.0f) : (-cosR * t) / maxf(1e-6f, sinR * vLen);
  if (C >= 1.0f && t < cosR) return;

  float L = C >= 1.0f ? 0.0f : (C <= -1.0f ? PI_F : acosf(C));
  float px[96], py[96];
  int n = 0;
  c->begin_path(c);
  if (L == 0.0f) {
    for (int i = 0; i < 36; i++) ell_rim(ell, ((float)i / 36.0f) * TAU_F, &px[n], &py[n]), n++;
  } else {
    int nArc = (int)ceilf((segs * L) / PI_F);
    if (nArc < 8) nArc = 8;
    if (nArc > 48) nArc = 48;
    for (int i = 0; i <= nArc; i++) {
      float a = L * ((2.0f * i) / nArc - 1.0f);
      float ca = sinR * cosf(a), sa = sinR * sinf(a);
      Vec3 p = V3(d.x * cosR + r.x * ca + g.x * sa,
                  d.y * cosR + r.y * ca + g.y * sa,
                  d.z * cosR + r.z * ca + g.z * sa);
      ell_at(ell, p.x, p.y, p.z, &px[n], &py[n]);
      n++;
    }
    if (L < PI_F) {
      float ca = sinR * cosf(L), sa = sinR * sinf(L);
      Vec3 pEnd = V3(d.x * cosR + r.x * ca + g.x * sa,
                     d.y * cosR + r.y * ca + g.y * sa,
                     d.z * cosR + r.z * ca + g.z * sa);
      float aEnd = atan2f(v3_dot(pEnd, ell->e2), v3_dot(pEnd, ell->e1));
      float aMid = atan2f(v3_dot(d, ell->e2), v3_dot(d, ell->e1));
      float halfDelta = wrap_angle(aMid - aEnd);
      int nRim = (int)ceilf(fabsf(halfDelta) * 8.0f);
      if (nRim < 2) nRim = 2;
      if (nRim > 20) nRim = 20;
      for (int i = 1; i < 2 * nRim && n < 96; i++) {
        ell_rim(ell, aEnd + (halfDelta * i) / nRim, &px[n], &py[n]);
        n++;
      }
    }
  }
  trace_closed_poly(c, px, py, n);
  c->fill(c, color);
}

static int build_leg_hulls(const DogRigSolved *rig, const BreedCfg *b, int idx, Hull2D out[6]) {
  const SolvedLeg *L = &rig->legs[idx];
  Vec3 anchor = v3_lerp(L->hip, L->front ? rig->chest : rig->pelvis, 0.22f);
  Vec3 ctl = V3(L->knee.x * 1.7f - (L->hip.x + L->paw.x) * 0.35f,
                L->knee.y * 1.7f - (L->hip.y + L->paw.y) * 0.35f,
                L->knee.z * 1.7f - (L->hip.z + L->paw.z) * 0.35f);
  float up = rig->up;
  float r0 = L->front ? b->bFront[0] : mixf(b->bBack[0][0], b->bBack[0][1], up);
  float r1 = L->front ? b->bFront[1] : mixf(b->bBack[1][0], b->bBack[1][1], up);
  for (int i = 0; i <= 4; i++) {
    float u = (float)i / 4.0f;
    float r = (1.0f - u) * (1.0f - u) * r0 + 2.0f * u * (1.0f - u) * r1 + u * u * b->bPaw + 0.35f;
    out[i] = project_world_circle(v3_bezier(anchor, ctl, L->paw, u), r);
  }
  out[5] = project_world_circle(L->foot, b->bFoot[1] * 0.82f);
  return 6;
}

static int build_torso_hulls(const DogRigSolved *rig, const BreedCfg *b, Hull2D out[9]) {
  float up = rig->up;
  float stretchFix = clampf(powf(28.0f / maxf(rig->sl, 8.0f), 0.25f), 0.93f, 1.12f);
  float rPel  = mixf(b->bPelvis[0], b->bPelvis[1], up) * stretchFix;
  float rMid  = mixf(b->bMid[0],    b->bMid[1],    up) * stretchFix;
  float rCh   = mixf(b->bChest[0],  b->bChest[1],  up) * stretchFix;
  float rNeck = mixf(b->bNeck[0],   b->bNeck[1],   up);
  for (int i = 0; i < 6; i++) {
    float u = (float)i * 0.2f;
    float r = (1.0f - u) * (1.0f - u) * rPel + 2.0f * u * (1.0f - u) * rMid + u * u * rCh + 0.3f;
    out[i] = project_world_circle(v3_bezier(rig->pelvis, rig->mid, rig->chest, u), r);
  }
  const float nu[3] = { 0.22f, 0.42f, 0.62f };
  for (int i = 0; i < 3; i++) {
    float u = nu[i];
    out[6 + i] = project_world_circle(v3_bezier(rig->chest, rig->neckCtl, rig->head, u),
                                      mixf(rCh, rNeck, sqrtf(u)) * 0.88f);
  }
  return 9;
}

static void draw_shadow(DogCanvas *c, const DogPose *pose) {
  float alpha = clampf(pose->shadow.alpha, 0.0f, 1.0f) * 0.16f;
  if (alpha <= 0.002f) return;
  float sc = pose->shadow.scale > 0.01f ? pose->shadow.scale : 1.0f;
  const int layers = 8, step = 3;
  float rx = pose->root.x, rz = pose->root.z;
  c->save(c);
  c->transform(c, 1.0f, 0.0f, 0.0f, SIN_E, 0.0f, 0.0f);
  for (int i = 0; i < eCount; i++) {
    int base = i * N_DIR;
    float cx = rx + (shX[i] - rx) * sc, cz = rz + (shZ[i] - rz) * sc;
    float a = shA[i] * sc * sc, bb = shB[i] * sc * sc, cc = shC[i] * sc * sc;
    for (int d = 0; d < N_DIR; d += step) {
      float ux = DIR_X[d], uy = DIR_Y[d], px = a * ux + bb * uy, py = bb * ux + cc * uy;
      float r = sqrtf(maxf(1e-8f, px * ux + py * uy));
      supX[base + d] = cx + px / r;
      supY[base + d] = cz + py / r;
      supH[base + d] = cx * ux + cz * uy + r;
      supE[base + d] = r * 0.95f;
    }
  }
  DogColor col = color_with_alpha(0x00000000u, 1.0f - powf(1.0f - alpha, 1.0f / layers));
  for (int l = 0; l < layers; l++) {
    float off = mixf(-4.5f, 4.5f, (float)l / (layers - 1));
    c->begin_path(c);
    for (int ci = 0; ci < chainCount; ci++) {
      const PartChain *ch = &chains[ci];
      int inc = (ch->part >= PART_EARL && ch->b > ch->a) ? (ch->b - ch->a) : (ch->part == PART_TAIL ? 2 : 1);
      int end = ch->b > ch->a + 1 ? ch->b : ch->a + 1;
      for (int i = ch->a; i < end; i += inc) {
        int j = i + inc < ch->b ? i + inc : ch->b;
        int bA = i * N_DIR, bB = j * N_DIR;
        float eAOff = off * (0.55f + maxf(0.0f, eWorldY[i]) / 38.0f);
        float eBOff = off * (0.55f + maxf(0.0f, eWorldY[j]) / 38.0f);
        if (eAOff < -shMinR[i] && eBOff < -shMinR[j]) continue;
        for (int d = 0; d < N_DIR; d += step) {
          float ux = DIR_X[d], uy = DIR_Y[d];
          float o1 = maxf(eAOff, -supE[bA + d]), o2 = maxf(eBOff, -supE[bB + d]);
          bool pickA = (supH[bA + d] + o1 >= supH[bB + d] + o2);
          int idx = (pickA ? bA : bB) + d;
          float o = pickA ? o1 : o2;
          if (d == 0) c->move_to(c, supX[idx] + ux * o, supY[idx] + uy * o);
          else        c->line_to(c, supX[idx] + ux * o, supY[idx] + uy * o);
        }
        c->close_path(c);
      }
    }
    c->fill(c, col);
  }
  c->restore(c);
}

/* ============================================================================
 * 5b. Festive 3D New Year Scarf & Hat
 * ============================================================================ */
typedef struct {
  Vec3 ringPt[16];
  float ringRelD[16];
  float rTube;
  Vec3 knotPt;
  float knotRelD;
  Vec3 tailBack[4], tailFront[4];
  float tailBackR[4], tailFrontR[4];
} ScarfGeom;

static void build_scarf_geom(const DogRigSolved *rig, const DogPose *pose, const BreedCfg *b,
                             double time_sec, ScarfGeom *sg) {
  Vec3 spineDir = v3_nrm(v3_sub(rig->chest, rig->pelvis), V3(0, 1, 0));
  Vec3 bodySide = v3_nrm(v3_cross(rig->back, spineDir), V3(1, 0, 0));
  Vec3 neckDir  = v3_nrm(v3_sub(rig->head, rig->chest), V3(0, 1, 0));
  Vec3 neckSide = v3_nrm(v3_add(bodySide, neckDir, -v3_dot(bodySide, neckDir)), V3(1, 0, 0));
  Vec3 neckFwd  = v3_nrm(v3_cross(neckSide, neckDir), V3(0, 0, 1));

  float up = rig->up;
  float stretchFix = clampf(powf(28.0f / maxf(rig->sl, 8.0f), 0.25f), 0.93f, 1.12f);
  float rCh = mixf(b->bChest[0], b->bChest[1], up) * stretchFix;
  float rNeck = mixf(b->bNeck[0], b->bNeck[1], up);
  float rLoop = mixf(rCh, rNeck, sqrtf(0.36f)) * 0.96f;
  Vec3 ringC = v3_bezier(rig->chest, rig->neckCtl, rig->head, 0.36f);
  Vec3 viewW = V3(0.0f, SIN_E, COS_E);

  sg->rTube = 3.7f;
  for (int i = 0; i < 16; i++) {
    float a = ((float)i / 16.0f) * TAU_F;
    float ca = cosf(a), sa = sinf(a);
    Vec3 pt = v3_add(v3_add(v3_add(ringC, neckSide, rLoop * ca), neckFwd, rLoop * 1.04f * sa),
                     neckDir, -2.6f * sa);
    sg->ringPt[i] = pt;
    sg->ringRelD[i] = v3_dot(v3_sub(pt, ringC), viewW);
  }
  sg->knotPt = v3_add(v3_add(sg->ringPt[3], neckFwd, 2.5f), neckDir, -1.0f);
  sg->knotRelD = v3_dot(v3_sub(sg->knotPt, ringC), viewW);

  float floorY = pose->root.y + 3.4f;
  float wBack  = sinf((float)(time_sec * 4.2) + 0.8f) * 1.6f;
  float wFront = sinf((float)(time_sec * 4.2)) * 1.6f;
  for (int i = 0; i <= 3; i++) {
    float u = (float)i / 3.0f;
    Vec3 pb = v3_add(v3_add(v3_add(sg->knotPt, V3(0, -8.2f * u, 0), 1.0f),
                            neckSide, -2.4f * u + wBack * u * u), neckFwd, 1.4f * u);
    if (pb.y < floorY) pb.y = floorY;
    sg->tailBack[i] = pb; sg->tailBackR[i] = mixf(2.7f, 3.0f, u);

    Vec3 pf = v3_add(v3_add(v3_add(sg->knotPt, V3(0, -11.4f * u, 0), 1.0f),
                            neckSide,  3.2f * u + wFront * u * u), neckFwd, 2.6f * u);
    if (pf.y < floorY) pf.y = floorY;
    sg->tailFront[i] = pf; sg->tailFrontR[i] = mixf(3.0f, 3.5f, u);
  }
}

static void draw_scarf_ribbon(DogCanvas *c, const Vec3 pts[4], const float rads[4],
                              DogColor bodyCol, bool isSticker) {
  Hull2D hulls[4];
  for (int i = 0; i < 4; i++)
    hulls[i] = project_world_circle(pts[i], rads[i] + (isSticker ? 3.2f : 0.0f));
  fill_hull_chain(c, isSticker ? COL_STICKER : bodyCol, hulls, 4);
  if (isSticker) return;

  c->save(c);
  c->begin_path(c);
  append_hull_chain_subpath(c, hulls, 4);
  c->clip(c);
  Hull2D band[2] = {
    project_world_circle(v3_lerp(pts[2], pts[3], 0.45f), rads[3] * 0.85f),
    project_world_circle(v3_lerp(pts[2], pts[3], 0.58f), rads[3] * 0.92f)
  };
  fill_hull_chain(c, COL_FESTIVE_GOLD, band, 2);
  c->restore(c);

  Proj2 tip = project_pt(pts[3]);
  const float offs[3] = { -2.0f, 0.0f, 2.0f };
  for (int i = 0; i < 3; i++) {
    c->begin_path(c);
    c->add_ellipse(c, tip.x + offs[i], tip.y + 3.2f, 0.9f, 1.8f, 0.0f);
    c->fill(c, COL_FESTIVE_GOLD);
  }
}

/* mode: 0 = sticker, 1 = back, 2 = front */
static void draw_scarf_layer(DogCanvas *c, const ScarfGeom *sg, int mode) {
  float inflate = (mode == 0) ? 3.2f : 0.0f;
  bool isFront = (mode == 2);

  if (mode == 0) {
    c->begin_path(c);
    for (int i = 0; i < 16; i++) {
      Hull2D seg[2] = {
        project_world_circle(sg->ringPt[i], sg->rTube + inflate),
        project_world_circle(sg->ringPt[(i + 1) & 15], sg->rTube + inflate)
      };
      append_hull_chain_subpath(c, seg, 2);
    }
    Hull2D kh = project_world_circle(sg->knotPt, 4.4f + 3.2f);
    append_hull_chain_subpath(c, &kh, 1);
    c->fill(c, COL_STICKER);
    draw_scarf_ribbon(c, sg->tailBack, sg->tailBackR, COL_STICKER, true);
    draw_scarf_ribbon(c, sg->tailFront, sg->tailFrontR, COL_STICKER, true);
    return;
  }

  for (int pass = 0; pass < 2; pass++) {
    float rDelta = pass == 0 ? 0.35f : -0.15f;
    DogColor col = pass == 0 ? COL_FESTIVE_RED_DK : COL_FESTIVE_RED;
    c->begin_path(c);
    for (int i = 0; i < 16; i++) {
      int j = (i + 1) & 15;
      float midD = (sg->ringRelD[i] + sg->ringRelD[j]) * 0.5f;
      if (isFront ? (midD < -0.5f) : (midD >= -0.5f)) continue;
      Hull2D seg[2] = {
        project_world_circle(sg->ringPt[i], sg->rTube + rDelta),
        project_world_circle(sg->ringPt[j], sg->rTube + rDelta)
      };
      append_hull_chain_subpath(c, seg, 2);
    }
    c->fill(c, col);
  }

  for (int i = 0; i < 16; i += 4) {
    int j = (i + 1) & 15;
    float midD = (sg->ringRelD[i] + sg->ringRelD[j]) * 0.5f;
    if (isFront ? (midD < -0.5f) : (midD >= -0.5f)) continue;
    Proj2 pA = project_pt(sg->ringPt[i]);
    Proj2 pB = project_pt(v3_lerp(sg->ringPt[i], sg->ringPt[j], 0.28f));
    c->begin_path(c);
    c->move_to(c, pA.x, pA.y - 1.6f);
    c->line_to(c, pB.x, pB.y + 1.6f);
    c->stroke(c, COL_FESTIVE_GOLD, 1.4f, DOG_LINE_CAP_ROUND);
  }

  bool knotFront = (sg->knotRelD >= -1.5f);
  if (isFront == knotFront) {
    draw_scarf_ribbon(c, sg->tailBack, sg->tailBackR, COL_FESTIVE_RED_DK, false);
    draw_scarf_ribbon(c, sg->tailFront, sg->tailFrontR, COL_FESTIVE_RED, false);
    Hull2D k1 = project_world_circle(sg->knotPt, 4.5f);
    Hull2D k2 = project_world_circle(v3_add(sg->knotPt, V3(0, 0.4f, 0), 1.0f), 3.9f);
    fill_hull_chain(c, COL_FESTIVE_RED_DK, &k1, 1);
    fill_hull_chain(c, COL_FESTIVE_RED_HI, &k2, 1);
    Proj2 k2d = project_pt(sg->knotPt);
    c->begin_path(c);
    c->add_ellipse(c, k2d.x, k2d.y, 1.5f, 1.5f, 0.0f);
    c->fill(c, COL_FESTIVE_GOLD);
  }
}

static void draw_festive_hat(DogCanvas *c, const DogRigSolved *rig, const BreedCfg *b, bool isSticker) {
  float baseY = b->skull[1] * 0.84f, baseZ = 1.2f;
  float inf = isSticker ? 3.2f : 0.0f;
  Hull2D brimH = project_head_ellipsoid(rig, 0, baseY + 1.2f, baseZ, 11.2f, 2.5f, 11.0f, 0, 0, inf);
  Hull2D dome[3] = {
    project_head_ellipsoid(rig, 0, baseY + 2.3f, baseZ,        10.4f, 2.8f, 10.2f, 0, 0, inf),
    project_head_ellipsoid(rig, 0, baseY + 4.0f, baseZ,         9.8f, 4.8f,  9.6f, 0, 0, inf),
    project_head_ellipsoid(rig, 0, baseY + 6.8f, baseZ - 0.2f,  7.6f, 4.2f,  7.6f, 0, 0, inf)
  };
  Hull2D pomH = project_head_ellipsoid(rig, 0, baseY + 12.1f, baseZ - 0.2f, 3.3f, 3.3f, 3.3f, 0, 0, inf);

  if (isSticker) {
    c->begin_path(c);
    append_hull_chain_subpath(c, &brimH, 1);
    append_hull_chain_subpath(c, dome, 3);
    append_hull_chain_subpath(c, &pomH, 1);
    c->fill(c, COL_STICKER);
    return;
  }

  Hull2D goldRim = project_head_ellipsoid(rig, 0, baseY + 1.2f, baseZ, 11.2f, 2.5f, 11.0f, 0, 0, 0.45f);
  fill_hull_chain(c, COL_FESTIVE_GOLD_RM, &goldRim, 1);
  fill_hull_chain(c, COL_FESTIVE_GOLD, &brimH, 1);

  Hull2D redRim = project_head_ellipsoid(rig, 0, baseY + 2.3f, baseZ, 10.4f, 2.8f, 10.2f, 0, 0, 0.25f);
  fill_hull_chain(c, COL_FESTIVE_RED_DK, &redRim, 1);
  fill_hull_chain(c, COL_FESTIVE_RED, dome, 3);

  Hull2D hiH = project_head_ellipsoid(rig, -1.4f, baseY + 7.2f, baseZ + 1.6f, 4.6f, 2.6f, 4.6f, 0, 0, 0.0f);
  fill_hull_chain(c, COL_FESTIVE_RED_HI, &hiH, 1);

  float headFacing = v3_dot(rig->hz, V3(0.0f, SIN_E, COS_E)) / b->headScale;
  if (headFacing > 0.12f) {
    float a = smoothf(headFacing, 0.12f, 0.42f);
    Proj2 pts[4] = {
      project_pt(rig_hp(rig,  0.0f, baseY + 7.4f, baseZ + 9.2f)),
      project_pt(rig_hp(rig,  2.8f, baseY + 4.8f, baseZ + 9.3f)),
      project_pt(rig_hp(rig,  0.0f, baseY + 2.3f, baseZ + 9.7f)),
      project_pt(rig_hp(rig, -2.8f, baseY + 4.8f, baseZ + 9.3f))
    };
    c->save(c);
    c->set_alpha(c, c->get_alpha(c) * a);
    c->begin_path(c);
    c->move_to(c, pts[0].x, pts[0].y);
    for (int i = 1; i < 4; i++) c->line_to(c, pts[i].x, pts[i].y);
    c->close_path(c);
    c->fill(c, COL_FESTIVE_GOLD);
    c->stroke(c, COL_FESTIVE_GOLD_RM, 0.85f, DOG_LINE_CAP_ROUND);
    Proj2 mid = project_pt(rig_hp(rig, 0.0f, baseY + 4.8f, baseZ + 9.6f));
    c->begin_path(c);
    c->add_ellipse(c, mid.x, mid.y, 1.15f, 1.15f, 0.0f);
    c->fill(c, COL_FESTIVE_RED);
    c->restore(c);
  }

  Hull2D topBase = project_head_ellipsoid(rig, 0, baseY + 10.4f, baseZ - 0.2f, 2.8f, 1.4f, 2.8f, 0, 0, 0.2f);
  Hull2D pomRim  = project_head_ellipsoid(rig, 0, baseY + 12.1f, baseZ - 0.2f, 3.3f, 3.3f, 3.3f, 0, 0, 0.4f);
  fill_hull_chain(c, COL_FESTIVE_RED_DK, &topBase, 1);
  fill_hull_chain(c, COL_FESTIVE_GOLD_RM, &pomRim, 1);
  fill_hull_chain(c, COL_FESTIVE_GOLD, &pomH, 1);
  Proj2 pHi = project_pt(rig_hp(rig, -1.0f, baseY + 13.0f, baseZ + 1.2f));
  c->begin_path(c);
  c->add_ellipse(c, pHi.x, pHi.y, 1.25f, 1.25f, 0.0f);
  c->fill(c, COL_FESTIVE_GOLD_HI);
}

static void paint_single_ear(DogCanvas *c, const DogRigSolved *rig, const BreedCfg *b,
                             const EarSeg *segs, int cnt) {
  Hull2D h[8];
  if (b->earType == EAR_FLOPPY) {
    for (int i = 0; i < cnt; i++)
      h[i] = project_head_ellipsoid(rig, segs[i].x, segs[i].y, segs[i].z,
                                    segs[i].hw, segs[i].hh, segs[i].th, segs[i].a, segs[i].b, 0.55f);
    fill_hull_chain(c, b->earCol, h, cnt);
  } else if (b->earType == EAR_UPRIGHT) {
    for (int i = 0; i < cnt; i++)
      h[i] = project_head_ellipsoid(rig, segs[i].x, segs[i].y, segs[i].z,
                                    segs[i].hw, segs[i].hh, segs[i].th, segs[i].a, segs[i].b, 0.25f);
    fill_hull_chain(c, b->earCol, h, cnt);
    if (b->hasInnerEar) {
      float earFwd = rig->hz.y * SIN_E + rig->hz.z * COS_E;
      float innerAlpha = smoothf(earFwd / b->headScale, 0.12f, 0.45f);
      if (innerAlpha > 0.02f && cnt > 2) {
        Hull2D ih[8]; int ic = 0;
        for (int i = 1; i < cnt - 1; i++)
          ih[ic++] = project_head_ellipsoid(rig, segs[i].x, segs[i].y, segs[i].z + segs[i].th * 0.55f,
                                            segs[i].hw * 0.54f, segs[i].hh * 0.75f, segs[i].th * 0.4f,
                                            segs[i].a, segs[i].b, 0.1f);
        c->save(c);
        c->set_alpha(c, c->get_alpha(c) * innerAlpha);
        fill_hull_chain(c, b->innerEar, ih, ic);
        c->restore(c);
      }
    }
  } else {
    for (int i = 0; i < cnt; i++)
      h[i] = project_head_ellipsoid(rig, segs[i].x, segs[i].y, segs[i].z,
                                    segs[i].hw, segs[i].hh, segs[i].th, segs[i].a, segs[i].b, 0.25f);
    fill_hull_chain(c, b->earCol, h, cnt);
    if (b->hasInnerEar) {
      float earFwd = rig->hz.y * SIN_E + rig->hz.z * COS_E;
      float innerAlpha = smoothf(earFwd / b->headScale, 0.15f, 0.5f);
      if (innerAlpha > 0.02f && cnt > 5) {
        Hull2D ih[8]; int ic = 0;
        for (int i = 4; i < cnt - 1; i++)
          ih[ic++] = project_head_ellipsoid(rig, segs[i].x, segs[i].y, segs[i].z + segs[i].th * 0.45f,
                                            segs[i].hw * 0.5f, segs[i].hh * 0.7f, segs[i].th * 0.4f,
                                            segs[i].a, segs[i].b, 0.1f);
        c->save(c);
        c->set_alpha(c, c->get_alpha(c) * innerAlpha * 0.75f);
        fill_hull_chain(c, b->innerEar, ih, ic);
        c->restore(c);
      }
    }
    Hull2D topH[4];
    int tc = cnt < 4 ? cnt : 4;
    for (int i = 0; i < tc; i++)
      topH[i] = project_head_ellipsoid(rig, segs[i].x, segs[i].y, segs[i].z,
                                       segs[i].hw, segs[i].hh, segs[i].th, segs[i].a, segs[i].b, 0.35f);
    fill_hull_chain(c, b->earCol, topH, tc);
  }
}

static void draw_one_leg(DogCanvas *c, const DogRigSolved *rig, const BreedCfg *b, int idx) {
  Hull2D legHull[6];
  build_leg_hulls(rig, b, idx, legHull);
  fill_hull_chain(c, b->fur, legHull, 6);
  if (b->socks) {
    const SolvedLeg *L = &rig->legs[idx];
    Hull2D sock[3] = {
      project_world_circle(v3_lerp(L->paw, L->knee, b->sockH), b->bPaw + 0.65f),
      project_world_circle(L->paw, b->bPaw + 0.85f),
      project_world_circle(L->foot, b->bFoot[1] * 0.86f)
    };
    c->save(c);
    c->begin_path(c);
    append_hull_chain_subpath(c, legHull, 6);
    c->clip(c);
    fill_hull_chain(c, b->cream, sock, 3);
    c->restore(c);
  }
}

static void draw_tail_part(DogCanvas *c, const DogRigSolved *rig, const BreedCfg *b) {
  Hull2D th[14];
  for (int i = 0; i < rig->tailCount; i++)
    th[i] = project_world_circle(rig->tail[i], rig->tailR[i] + 0.4f);
  fill_hull_chain(c, b->fur, th, rig->tailCount);
  if (b->tailTipCream) {
    int start = b->isCorgi ? 0 : (rig->tailCount > 4 ? rig->tailCount - 4 : 0);
    int n = rig->tailCount - start;
    Hull2D tip[14];
    for (int i = 0; i < n; i++)
      tip[i] = project_world_circle(rig->tail[start + i], rig->tailR[start + i] + 0.8f);
    c->save(c);
    c->begin_path(c);
    append_hull_chain_subpath(c, th, rig->tailCount);
    c->clip(c);
    fill_hull_chain(c, b->cream, tip, n);
    c->restore(c);
  }
}

static void draw_torso_part(DogCanvas *c, const DogRigSolved *rig, const BreedCfg *b) {
  Hull2D torsoHull[9];
  build_torso_hulls(rig, b, torsoHull);
  fill_hull_chain(c, b->fur, torsoHull, 9);

  Vec3 spineDir = v3_nrm(v3_sub(rig->chest, rig->pelvis), V3(0, 1, 0));
  Vec3 side = v3_nrm(v3_cross(rig->back, spineDir), V3(1, 0, 0));
  float halfL = v3_len(v3_sub(rig->chest, rig->pelvis)) * 0.5f;
  float rB = mixf(b->bMid[0], b->bMid[1], rig->up);
  Vec3 torsoC = v3_lerp(rig->pelvis, rig->chest, 0.54f);
  EllFrame ell = make_ellipsoid_frame(torsoC, v3_scale(side, rB * 1.02f),
                                      v3_scale(rig->back, rB * 1.02f),
                                      v3_scale(spineDir, halfL + rB * 1.02f));
  c->save(c);
  c->begin_path(c);
  append_hull_chain_subpath(c, torsoHull, 9);
  c->clip(c);
  if (b->chestBib) {
    if (b->tallBib) draw_spherical_cap(c, &ell, 0.0f, -0.06f, 0.998f, 0.62f, b->cream, 32);
    else            draw_spherical_cap(c, &ell, 0.0f, -0.22f, 0.975f, 0.64f, b->cream, 32);
  }
  if (b->whiteRump)
    draw_spherical_cap(c, &ell, 0.0f, -0.14f, -0.99f, 0.62f, b->cream, 28);
  c->restore(c);
}

static void draw_muzzle_group(DogCanvas *c, const DogRigSolved *rig, const DogPose *pose,
                              const BreedCfg *b, double time_sec, float headFacing) {
  DogColor muzzleCol = b->softMuzzle ? 0xFFF4D594u : b->cream;
  float open = clampf(pose->mouth.open, 0.0f, 1.1f);
  Hull2D mList[2] = {
    project_head_ellipsoid(rig, b->muzzle[1].x, b->muzzle[1].y, b->muzzle[1].z,
                           b->muzzle[1].r[0], b->muzzle[1].r[1], b->muzzle[1].r[2], 0, 0, 0.7f),
    project_head_ellipsoid(rig, b->muzzle[2].x, b->muzzle[2].y, b->muzzle[2].z,
                           b->muzzle[2].r[0], b->muzzle[2].r[1], b->muzzle[2].r[2], 0, 0, 0.7f)
  };
  Hull2D noseH = project_head_ellipsoid(rig, b->nose.x, b->nose.y, b->nose.z,
                                        b->nose.r[0], b->nose.r[1], b->nose.r[2], 0, 0, 0.2f);
  bool hasJaw = (open > 0.04f);
  HeadEllSpec jaw = hasJaw ? jaw_ellipsoid_spec(pose, b) : (HeadEllSpec){0};

  if (headFacing < -0.1f) {
    fill_hull_chain(c, COL_NOSE, &noseH, 1);
  }
  if (hasJaw) {
    Hull2D jh[2] = {
      project_head_ellipsoid(rig, b->muzzle[1].x, b->muzzle[1].y, b->muzzle[1].z,
                             b->muzzle[1].r[0], b->muzzle[1].r[1], b->muzzle[1].r[2], 0, 0, 0.5f),
      project_head_ellipsoid(rig, jaw.x, jaw.y, jaw.z, jaw.r[0], jaw.r[1], jaw.r[2], 0, 0, 0.6f)
    };
    fill_hull_chain(c, muzzleCol, jh, 2);
    Hull2D mh[3] = {
      project_head_ellipsoid(rig, 0, -9.0f, 17.5f, 5.4f, 1.8f, 2.8f, 0, 0, 0.2f),
      project_head_ellipsoid(rig, 0, -9.2f, 25.2f, 6.4f, 2.6f, 4.6f, 0, 0, 0.2f),
      project_head_ellipsoid(rig, 0, jaw.y + 2.5f, jaw.z + 0.2f, 5.4f, 1.8f, 3.6f, 0, 0, 0.2f)
    };
    fill_hull_chain(c, COL_MOUTH, mh, 3);
    if (open > 0.15f) {
      HeadEllSpec tg[3];
      tongue_ellipsoid_specs(pose, &jaw, time_sec, tg);
      Hull2D th[3];
      for (int i = 0; i < 3; i++)
        th[i] = project_head_ellipsoid(rig, tg[i].x, tg[i].y, tg[i].z, tg[i].r[0], tg[i].r[1], tg[i].r[2], 0, 0, 0.2f);
      fill_hull_chain(c, COL_TONGUE, th, 3);
    }
  }
  fill_hull_chain(c, muzzleCol, mList, 2);
  if (headFacing >= -0.1f) {
    fill_hull_chain(c, COL_NOSE, &noseH, 1);
    if (headFacing > 0.25f) {
      Proj2 np = project_pt(rig_hp(rig, b->nose.x - 1.0f, b->nose.y + 1.2f, b->nose.z + 2.0f));
      c->begin_path(c);
      c->add_ellipse(c, np.x, np.y, 1.7f, 1.0f, -0.3f);
      c->fill(c, color_with_alpha(0x00FFFFFFu, 0.28f));
    }
  }
}

static void draw_head_group(DogCanvas *c, const DogRigSolved *rig, const DogPose *pose,
                            const BreedCfg *b, double time_sec) {
  float headFacing = v3_dot(rig->hz, V3(0.0f, SIN_E, COS_E)) / b->headScale;
  EllFrame headEll = make_ellipsoid_frame(rig->head, v3_scale(rig->hx, b->skull[0] * 1.02f),
                                          v3_scale(rig->hy, b->skull[1] * 1.02f),
                                          v3_scale(rig->hz, b->skull[2] * 1.02f));
  Hull2D skullHull = project_head_ellipsoid(rig, 0, 0, 0, b->skull[0], b->skull[1], b->skull[2], 0, 0, 0.35f);

  const EarSeg *eSegs[2] = { rig->earL, rig->earR };
  int eCnts[2] = { rig->earLCount, rig->earRCount };
  float eDpt[2];
  for (int i = 0; i < 2; i++) {
    const EarSeg *m = &eSegs[i][eCnts[i] >> 1];
    eDpt[i] = project_pt(rig_hp(rig, m->x, m->y, m->z)).depth;
  }
  int order[2] = { 0, 1 };
  if (eDpt[0] > eDpt[1]) { order[0] = 1; order[1] = 0; }
  float hDepth = project_pt(rig->head).depth;

  if (headFacing < 0.0f) draw_muzzle_group(c, rig, pose, b, time_sec, headFacing);
  for (int k = 0; k < 2; k++) {
    int ei = order[k];
    if (eDpt[ei] < hDepth) paint_single_ear(c, rig, b, eSegs[ei], eCnts[ei]);
  }
  fill_hull_chain(c, b->fur, &skullHull, 1);

  if (headFacing >= -0.15f) {
    c->save(c);
    c->begin_path(c);
    append_hull_chain_subpath(c, &skullHull, 1);
    c->clip(c);
    if (b->cheekMask) {
      draw_spherical_cap(c, &headEll,  0.56f, -0.46f, 0.69f, 0.60f, b->cream, 28);
      draw_spherical_cap(c, &headEll, -0.56f, -0.46f, 0.69f, 0.60f, b->cream, 28);
    }
    if (b->huskyMask) {
      draw_spherical_cap(c, &headEll,  0.52f, -0.18f, 0.83f, 0.64f, b->cream, 28);
      draw_spherical_cap(c, &headEll, -0.52f, -0.18f, 0.83f, 0.64f, b->cream, 28);
      draw_spherical_cap(c, &headEll,  0.00f, -0.42f, 0.91f, 0.60f, b->cream, 28);
      draw_spherical_cap(c, &headEll,  0.00f,  0.44f, 0.90f, 0.24f, b->fur,   24);
    }
    if (b->brows) {
      draw_spherical_cap(c, &headEll,  0.27f, 0.56f, 0.78f, 0.13f, b->cream, 20);
      draw_spherical_cap(c, &headEll, -0.27f, 0.56f, 0.78f, 0.13f, b->cream, 20);
    }
    if (b->blaze) {
      const float hSegs[4][2] = {{0.04f, 0.13f}, {0.24f, 0.11f}, {0.54f, 0.10f}, {0.68f, 0.08f}};
      const float oSegs[4][2] = {{0.02f, 0.14f}, {0.22f, 0.13f}, {0.42f, 0.11f}, {0.58f, 0.09f}};
      const float (*segs)[2] = b->huskyMask ? hSegs : oSegs;
      for (int i = 0; i < 4; i++)
        draw_spherical_cap(c, &headEll, 0.0f, sinf(segs[i][0]), cosf(segs[i][0]), segs[i][1], b->cream, 20);
    }
    c->restore(c);
  }
  if (headFacing >= 0.0f) draw_muzzle_group(c, rig, pose, b, time_sec, headFacing);
  for (int k = 0; k < 2; k++) {
    int ei = order[k];
    if (eDpt[ei] >= hDepth) paint_single_ear(c, rig, b, eSegs[ei], eCnts[ei]);
  }
}

static void paint_dog_markings(DogCanvas *c, const DogRigSolved *rig, const DogPose *pose,
                               const BreedCfg *b, double time_sec, const ScarfGeom *scarf) {
  float headZ = rig->head.z, chestZ = rig->chest.z, pelvisZ = rig->pelvis.z;
  float bodyFwdZ = v3_nrm(v3_sub(rig->chest, rig->pelvis), V3(0, 0, 1)).z;
  float tailMidZ = rig->tail[0].z * 0.65f + rig->tail[rig->tailCount >> 1].z * 0.35f;

  typedef struct { int idx; float legZ; bool near, raisedFront; } LegItem;
  LegItem items[4];
  const float legY[4] = { pose->legFL.y, pose->legFR.y, pose->legBL.y, pose->legBR.y };
  for (int i = 0; i < 4; i++) {
    const SolvedLeg *L = &rig->legs[i];
    float refZ = L->front ? chestZ : pelvisZ;
    float mountZ = L->hip.z + (L->front ? bodyFwdZ * 2.0f : -bodyFwdZ * 2.0f);
    float legZ = (L->hip.z + L->knee.z + L->paw.z) / 3.0f;
    items[i].idx = i;
    items[i].legZ = legZ;
    items[i].near = (mountZ >= refZ);
    items[i].raisedFront = (L->front && legY[i] > 14.0f && legZ > headZ);
  }
  for (int i = 0; i < 4; i++) {
    for (int j = i + 1; j < 4; j++) {
      if (items[j].legZ < items[i].legZ) { LegItem tmp = items[i]; items[i] = items[j]; items[j] = tmp; }
    }
  }
  bool tailInFront = (tailMidZ > pelvisZ);
  bool headBehindBody = (headZ < chestZ - 2.0f);

  if (scarf) draw_scarf_layer(c, scarf, 1); /* back half of scarf */

  /* Clipped body + back/near legs */
  c->save(c);
  trace_smooth_loops(c, &s_body_loops);
  c->clip(c);
  if (!tailInFront) draw_tail_part(c, rig, b);
  for (int i = 0; i < 4; i++) if (!items[i].near) draw_one_leg(c, rig, b, items[i].idx);
  if (headBehindBody) draw_head_group(c, rig, pose, b, time_sec);
  draw_torso_part(c, rig, b);
  for (int i = 0; i < 4; i++) if (items[i].near && !items[i].raisedFront) draw_one_leg(c, rig, b, items[i].idx);
  c->restore(c);

  /* Front scarf unclipped so knit + gold tassels protrude cleanly into white sticker halo */
  if (scarf && !headBehindBody) draw_scarf_layer(c, scarf, 2);

  /* Front head + raised paws + near tail */
  c->save(c);
  trace_smooth_loops(c, &s_body_loops);
  c->clip(c);
  if (!headBehindBody) draw_head_group(c, rig, pose, b, time_sec);
  for (int i = 0; i < 4; i++) if (items[i].near && items[i].raisedFront) draw_one_leg(c, rig, b, items[i].idx);
  if (tailInFront) draw_tail_part(c, rig, b);
  c->restore(c);

  if (scarf && headBehindBody) {
    draw_scarf_layer(c, scarf, 2);
    if (tailInFront) {
      c->save(c);
      trace_smooth_loops(c, &s_body_loops);
      c->clip(c);
      draw_tail_part(c, rig, b);
      c->restore(c);
    }
  }
}

typedef struct { float u, v, f; bool ok; } DecalPt;

static DecalPt sample_skull_decal(const DogRigSolved *rig, const BreedCfg *b,
                                  float cx, float cy, float cz, Vec3 right, Vec3 up,
                                  float u, float v, float tol) {
  float x = cx + right.x * u + up.x * v;
  float y = cy + right.y * u + up.y * v;
  float z = cz + right.z * u + up.z * v;
  const float *sk = b->skull;
  float s = 1.0f / sqrtf((x / sk[0]) * (x / sk[0]) + (y / sk[1]) * (y / sk[1]) + (z / sk[2]) * (z / sk[2]));
  x *= s; y *= s; z *= s;
  float nx = x / (sk[0] * sk[0]), ny = y / (sk[1] * sk[1]), nz = z / (sk[2] * sk[2]);
  float nl = hypot3f(nx, ny, nz);
  float wy = rig->hx.y * nx + rig->hy.y * ny + rig->hz.y * nz;
  float wz = rig->hx.z * nx + rig->hy.z * ny + rig->hz.z * nz;
  float facing = (wy * SIN_E + wz * COS_E) / maxf(1e-6f, nl) / b->headScale;
  Proj2 sp = project_pt(rig_hp(rig, x, y, z));
  DecalPt out = { sp.x, sp.y, facing, facing > 0.05f && depth_at(sp.x, sp.y, 1 << PART_SKULL) < sp.depth + tol };
  return out;
}

static void draw_eyes(DogCanvas *c, const DogRigSolved *rig, const DogPose *pose, const BreedCfg *b, float viewScale) {
  float open = clampf(pose->eyes.open, 0.0f, 1.2f);
  float happy = clampf(pose->eyes.happy, 0.0f, 1.0f);
  float minW = 0.95f / maxf(1.0f, viewScale);
  float baseAlpha = c->get_alpha(c);

  for (int si = 0; si < 2; si++) {
    int side = si == 0 ? 1 : -1;
    float az = side * b->eyeAz + clampf(pose->eyes.lookX, -1.0f, 1.0f) * 0.09f;
    float el = b->eyeEl + clampf(pose->eyes.lookY, -1.0f, 1.0f) * 0.08f;
    float dx = sinf(az) * cosf(el), dy = sinf(el), dz = cosf(az) * cosf(el);
    const float *sk = b->skull;
    float inv = 1.0f / sqrtf((dx / sk[0]) * (dx / sk[0]) + (dy / sk[1]) * (dy / sk[1]) + (dz / sk[2]) * (dz / sk[2]));
    float cx = dx * inv, cy = dy * inv, cz = dz * inv;
    Vec3 normal = v3_nrm(V3(cx / (sk[0] * sk[0]), cy / (sk[1] * sk[1]), cz / (sk[2] * sk[2])), V3(0, 0, 1));
    Vec3 right = v3_nrm(V3(normal.z, 0.0f, -normal.x), V3(1, 0, 0));
    Vec3 up = v3_cross(normal, right);

    DecalPt centerPt = sample_skull_decal(rig, b, cx, cy, cz, right, up, 0.0f, 0.0f, 0.4f);
    float vis = smoothf(centerPt.f, 0.08f, 0.26f);
    if (vis <= 0.0f) continue;
    c->set_alpha(c, baseAlpha * vis);

    float closed = maxf(happy, 1.0f - smoothf(open, 0.3f, 0.55f));
    float S = minf(open, 1.0f);
    float topK = S > 0.12f ? mixf(0.3f, 1.0f, (S - 0.12f) / 0.88f) : mixf(-0.5f, 0.3f, S / 0.12f);
    float botK = mixf(-0.5f, -1.0f, minf(1.0f, S / 0.3f));
    topK = mixf(topK, 0.62f, happy);
    botK = mixf(botK, 0.62f, happy);
    float yOff = mixf(mixf(1.2f, 0.0f, S), -2.0f, happy);
    float R = b->eyeR;

    DecalPt pts[28], okPts[28];
    int okCount = 0;
    for (int i = 0; i < 28; i++) {
      float a = ((float)i / 28.0f) * TAU_F, sa = sinf(a);
      pts[i] = sample_skull_decal(rig, b, cx, cy, cz, right, up,
                                  cosf(a) * R * mixf(1.0f, 1.05f, maxf(happy, 1.0f - S)),
                                  yOff + R * (sa > 0.0f ? topK * sa : -botK * sa), 0.4f);
      if (pts[i].ok) okPts[okCount++] = pts[i];
    }
    if (okCount < 2) continue;

    if (closed <= 0.5f && okCount > 5) {
      c->begin_path(c);
      for (int i = 0; i < okCount; i++) {
        if (i == 0) c->move_to(c, okPts[i].u, okPts[i].v);
        else        c->line_to(c, okPts[i].u, okPts[i].v);
      }
      c->close_path(c);
      c->fill(c, b->hasIris ? b->iris : b->pupil);

      if (b->hasIris) {
        DecalPt pPts[20]; int pCount = 0;
        float pR = R * 0.56f;
        for (int i = 0; i < 20; i++) {
          float a = ((float)i / 20.0f) * TAU_F, sa = sinf(a);
          DecalPt pt = sample_skull_decal(rig, b, cx, cy, cz, right, up,
                                          cosf(a) * pR, yOff + pR * (sa > 0.0f ? topK * sa : -botK * sa), 0.4f);
          if (pt.ok) pPts[pCount++] = pt;
        }
        if (pCount > 4) {
          c->begin_path(c);
          for (int i = 0; i < pCount; i++) {
            if (i == 0) c->move_to(c, pPts[i].u, pPts[i].v);
            else        c->line_to(c, pPts[i].u, pPts[i].v);
          }
          c->close_path(c);
          c->fill(c, b->pupil);
        }
      }
      DecalPt shine = sample_skull_decal(rig, b, cx, cy, cz, right, up, side * 1.4f, 1.6f, 0.4f);
      if (shine.ok) {
        c->begin_path(c);
        c->add_ellipse(c, shine.u, shine.v, 1.4f, 1.4f, 0.0f);
        c->fill(c, 0xFFFFFFFFu);
      }
    }

    float avgF = 0.0f;
    for (int i = 0; i < okCount; i++) avgF += okPts[i].f;
    avgF /= okCount;
    DogColor strokeCol = closed > 0.5f ? b->lid : b->eye;
    float lw = maxf(minW, (b->hasIris ? 1.55f : 1.45f) * mixf(1.0f, 1.15f, happy) *
                          (0.45f + 0.55f * clampf(avgF * 1.15f, 0.0f, 1.0f)));
    c->begin_path(c);
    if (okCount == 28) {
      for (int i = 0; i < 28; i++) {
        if (i == 0) c->move_to(c, pts[i].u, pts[i].v);
        else        c->line_to(c, pts[i].u, pts[i].v);
      }
      c->close_path(c);
    } else {
      bool on = false;
      for (int i = 0; i < 28; i++) {
        if (pts[i].ok) {
          if (on) c->line_to(c, pts[i].u, pts[i].v);
          else    c->move_to(c, pts[i].u, pts[i].v);
          on = true;
        } else on = false;
      }
    }
    c->stroke(c, strokeCol, lw, DOG_LINE_CAP_ROUND);
  }
  c->set_alpha(c, baseAlpha);
}

static float s_rim_w[MAX_POLY], s_rim_w2[MAX_POLY], s_rim_nx[MAX_POLY], s_rim_ny[MAX_POLY];

static void draw_self_occlusion_rim(DogCanvas *c, const DogRigSolved *rig, const BreedCfg *b, float viewScale) {
  float strokeW = maxf(0.85f, 1.1f / maxf(1.0f, viewScale));
  c->begin_path(c);
  for (int ci = 0; ci < chainCount; ci++) {
    const PartChain *ch = &chains[ci];
    if (!ch->rim) continue;
    int rimType = ch->rim, selfBit = 1 << ch->part;
    int mask = rimType == 1 ? selfBit
             : rimType == 2 ? (selfBit | (1 << PART_EARL) | (1 << PART_EARR))
                            : (selfBit | (1 << PART_SKULL));
    float dLo = rimType == 3 ? 3.5f : (rimType == 2 ? 0.8f : 0.6f);
    float dHi = rimType == 3 ? 12.0f : (rimType == 2 ? 5.0f : 3.6f);
    bool hasEarTip = (rimType == 3 && b->earType == EAR_UPRIGHT);
    Proj2 earTip = hasEarTip ? project_pt(ch->part == PART_EARL ? rig->earLTip : rig->earRTip) : (Proj2){0};

    int box[4]; part_box(ch->part, box);
    extract_contours(partGrid[ch->part], 0.0f, 2, box[0], box[1], box[2], box[3], &s_rim_loops);
    for (int li = 0; li < s_rim_loops.count; li++) {
      int n = s_rim_loops.len[li];
      const float *px = s_rim_loops.x[li], *py = s_rim_loops.y[li];
      bool any = false;
      for (int i = 0; i < n; i++) {
        int i0 = (i - 2 + n) % n, i1 = (i + 2) % n;
        float dx = px[i1] - px[i0], dy = py[i1] - py[i0];
        float dl = hypot2f(dx, dy); if (dl < 1e-6f) dl = 1.0f;
        s_rim_nx[i] = dy / dl; s_rim_ny[i] = -dx / dl;
        s_rim_w[i] = 0.0f;
        float ux = px[i], uy = py[i];
        float localD = 0.0f, sumW = 0.0f;
        for (int k = 0; k < eCount; k++) {
          if (ePart[k] != ch->part) continue;
          float ox = ux - eX[k], oy = uy - eY[k];
          float dist = hypot2f(ox, oy) - eMeanR[k];
          if (dist > 12.0f) continue;
          float kw = dist > 0.0f ? expf(-dist / 1.5f) : 1.0f;
          localD += kw * (eD[k] + eKU[k] * ox + eKV[k] * oy);
          sumW += kw;
        }
        if (sumW < 1e-8f) continue;
        localD /= sumW;
        float bgD = depth_at(ux + s_rim_nx[i] * 0.6f, uy + s_rim_ny[i] * 0.6f, mask);
        int gx = (int)floorf((ux - gX0) / gStep + 0.5f); if (gx < 0) gx = 0; if (gx >= gW) gx = gW - 1;
        int gy = (int)floorf((uy - gY0) / gStep + 0.5f); if (gy < 0) gy = 0; if (gy >= gH) gy = gH - 1;
        float insideBody = -totalGrid[gy * gW + gx];
        if (bgD > -1e8f && bgD < localD + 0.4f) {
          float tipFade = hasEarTip ? 1.0f - smoothf(hypot2f(ux - earTip.x, uy - earTip.y), 7.0f, 15.0f) : 1.0f;
          s_rim_w[i] = smoothf(localD - bgD, dLo, dHi) * smoothf(insideBody, 0.8f, 2.6f) * tipFade;
          if (s_rim_w[i] > 0.0f) any = true;
        }
      }
      if (!any) continue;
      int rad = (int)floorf(2.4f / gStep + 0.5f); if (rad < 1) rad = 1;
      for (int m = 0; m < 4; m++) {
        bool useMax = (m == 0 || m == 3);
        for (int i = 0; i < n; i++) {
          float v = s_rim_w[i];
          for (int k = -rad; k <= rad; k++) {
            float o = s_rim_w[(i + k + n) % n];
            v = useMax ? maxf(v, o) : minf(v, o);
          }
          s_rim_w2[i] = v;
        }
        memcpy(s_rim_w, s_rim_w2, (size_t)n * sizeof(float));
      }
      for (int pass = 0; pass < 2; pass++) {
        for (int i = 0; i < n; i++) {
          float sum = 0.0f;
          for (int k = -rad; k <= rad; k++) sum += s_rim_w[(i + k + n) % n];
          s_rim_w2[i] = sum / (float)(2 * rad + 1);
        }
        memcpy(s_rim_w, s_rim_w2, (size_t)n * sizeof(float));
      }
      int off = 0;
      while (off < n && s_rim_w[off] > 0.04f) off++;
      if (off == n) off = 0;
      for (int i = 0; i < n; ) {
        if (s_rim_w[(off + i) % n] <= 0.04f) { i++; continue; }
        int j = i;
        float arcLen = 0.0f, peak = 0.0f;
        while (j < n && s_rim_w[(off + j) % n] > 0.04f) {
          int ia = (off + j) % n, ib = (ia + 1) % n;
          arcLen += hypot2f(px[ib] - px[ia], py[ib] - py[ia]);
          peak = maxf(peak, s_rim_w[ia]);
          j++;
        }
        if (arcLen > 8.0f && peak > 0.42f) {
          for (int k = i; k < j; k++) {
            int id = (off + k) % n;
            if (k == i) c->move_to(c, px[id], py[id]);
            else        c->line_to(c, px[id], py[id]);
          }
          for (int k = j - 1; k >= i; k--) {
            int id = (off + k) % n;
            float tw = s_rim_w[id] * strokeW;
            c->line_to(c, px[id] - s_rim_nx[id] * tw, py[id] - s_rim_ny[id] * tw);
          }
          c->close_path(c);
        }
        i = j;
      }
    }
  }
  c->fill(c, b->rim);
}

/* FX: zzz, hearts, paw impacts, comic bark bubble */
typedef struct { char ch; float w; int strokes; int pts[3]; float xy[3][9][2]; } GlyphDef;
static const GlyphDef GLYPHS[] = {
  { 'W', 11.5f, 1, {5}, {{{0,0},{2.6f,10},{5.8f,2.8f},{8.8f,9.8f},{11.6f,-0.3f}}} },
  { 'O',  9.0f, 1, {9}, {{{5,0},{1.4f,1},{0,5},{1.6f,9.2f},{5,10},{8.4f,8.2f},{9,4.2f},{7.2f,0.7f},{4.2f,0.1f}}} },
  { 'F',  6.4f, 2, {3,2}, {{{6.4f,0},{0.4f,0.2f},{0.1f,10.2f}}, {{0,5.1f},{5.0f,4.7f}}} },
  { 'A',  8.4f, 2, {3,2}, {{{0,10.2f},{4.3f,-0.2f},{8.5f,10.0f}}, {{1.8f,6.7f},{6.8f,6.3f}}} },
  { 'R',  7.0f, 3, {2,5,2}, {{{0.3f,10.2f},{0.2f,0.1f}}, {{0,0.3f},{4.4f,-0.1f},{6.3f,2.3f},{4.2f,5.0f},{0.4f,5.4f}}, {{2.8f,5.3f},{6.9f,10.1f}}} },
  { '!',  1.6f, 2, {2,2}, {{{0.9f,-0.6f},{0.5f,6.4f}}, {{0.3f,9.6f},{0.6f,10.0f}}} }
};

static const GlyphDef *find_glyph(char ch) {
  for (int i = 0; i < 6; i++) if (GLYPHS[i].ch == ch) return &GLYPHS[i];
  return &GLYPHS[5];
}

static void draw_cloud(DogCanvas *c, float cx, float cy, float w, float h, float seed, float lw) {
  c->begin_path(c);
  for (int i = 0; i <= 40; i++) {
    float a = ((float)i / 40.0f) * TAU_F;
    float wobble = 1.0f + 0.045f * (sinf(2.0f * a + seed) * 0.5f + sinf(3.0f * a + seed * 1.7f) * 0.35f);
    float ca = cosf(a), sa = sinf(a);
    float px = cx + (ca >= 0 ? 1.0f : -1.0f) * powf(fabsf(ca), 0.88f) * w * wobble;
    float py = cy + (sa >= 0 ? 1.0f : -1.0f) * powf(fabsf(sa), 0.88f) * h * wobble;
    if (i == 0) c->move_to(c, px, py); else c->line_to(c, px, py);
  }
  c->close_path(c);
  c->fill(c, 0xFFFFFFFFu);
  c->stroke(c, COL_INK, lw, DOG_LINE_CAP_ROUND);
}

static void draw_fx(DogCanvas *c, const DogRigSolved *rig, const DogPose *pose, const BreedCfg *b, bool festive) {
  Proj2 head2d = project_pt(rig->head);
  float ph = pose->fx.phase - floorf(pose->fx.phase);
  c->save(c);

  if (pose->fx.zzz > 0.01f) {
    for (int i = 0; i < 3; i++) {
      float u = fmodf(ph + (float)i / 3.0f, 1.0f);
      float a = smoothf(u, 0.0f, 0.18f) * (1.0f - smoothf(u, 0.72f, 1.0f)) * pose->fx.zzz;
      if (a < 0.02f) continue;
      float sz = mixf(2.6f, 5.6f, u), lw = mixf(1.5f, 2.2f, u);
      c->save(c);
      c->set_alpha(c, a);
      c->translate(c, head2d.x + 18.0f + u * 18.0f + sinf(u * 7.0f) * 2.2f, head2d.y - 20.0f - u * 30.0f);
      c->rotate(c, -0.14f + 0.1f * sinf(u * 6.0f));
      c->begin_path(c);
      c->move_to(c, -sz * 0.8f, -sz); c->line_to(c, sz * 0.8f, -sz);
      c->line_to(c, -sz * 0.8f,  sz); c->line_to(c, sz * 0.8f,  sz);
      c->stroke(c, COL_STICKER, lw + 2.8f, DOG_LINE_CAP_ROUND);
      c->stroke(c, 0xFF3A3A3Au, lw, DOG_LINE_CAP_ROUND);
      c->restore(c);
    }
  }

  if (pose->fx.hearts > 0.01f) {
    for (int i = 0; i < 3; i++) {
      float u = fmodf(ph + (float)i / 3.0f, 1.0f);
      float a = smoothf(u, 0.0f, 0.15f) * (1.0f - smoothf(u, 0.7f, 1.0f)) * pose->fx.hearts;
      if (a < 0.02f) continue;
      float side = (i == 1) ? -1.0f : 1.0f;
      float sz = mixf(2.6f, 4.6f, smoothf(u, 0.0f, 0.5f));
      c->save(c);
      c->set_alpha(c, a);
      c->translate(c, head2d.x + side * (24.0f + 9.0f * u + 2.5f * sinf(u * 9.0f + i)), head2d.y - 16.0f - u * 30.0f);
      c->rotate(c, 0.15f * sinf(u * 8.0f + i));
      c->scale(c, sz, sz);
      c->begin_path(c);
      c->move_to(c, 0, 1.0f);
      c->cubic_to(c, -1.5f, -0.05f, -1.15f, -1.15f, -0.5f, -1.05f);
      c->cubic_to(c, -0.2f, -1.0f, 0.0f, -0.75f, 0.0f, -0.5f);
      c->cubic_to(c, 0.0f, -0.75f, 0.2f, -1.0f, 0.5f, -1.05f);
      c->cubic_to(c, 1.15f, -1.15f, 1.5f, -0.05f, 0.0f, 1.0f);
      c->close_path(c);
      c->stroke(c, COL_STICKER, 2.6f / sz, DOG_LINE_CAP_ROUND);
      DogColor hc = festive ? (i == 1 ? COL_FESTIVE_GOLD : COL_FESTIVE_RED_HI) : COL_AMBER;
      c->fill(c, hc);
      c->restore(c);
    }
  }

  float impacts[2] = { pose->fx.impactL, pose->fx.impactR };
  for (int li = 0; li < 2; li++) {
    float imp = impacts[li];
    if (imp <= 0.01f) continue;
    Vec3 f = rig->legs[li].foot;
    Vec3 fwd = rf_dir(&rig->F, V3(0, 0, 1));
    float ang0 = atan2f(fwd.x, fwd.z);
    float rIn = 11.0f + (1.0f - imp) * 7.0f, rLen = 3.0f + 5.0f * imp;
    c->set_alpha(c, clampf(imp * 1.8f, 0.0f, 1.0f));
    c->begin_path(c);
    for (int d = -2; d <= 2; d++) {
      float a = ang0 + d * 0.62f, k = (d & 1) ? 0.62f : 1.0f;
      c->move_to(c, f.x + sinf(a) * rIn, (f.z + cosf(a) * rIn) * SIN_E - pose->root.y * COS_E);
      c->line_to(c, f.x + sinf(a) * (rIn + rLen * k), (f.z + cosf(a) * (rIn + rLen * k)) * SIN_E - pose->root.y * COS_E);
    }
    c->stroke(c, COL_STICKER, 4.4f, DOG_LINE_CAP_ROUND);
    c->stroke(c, 0xFF2B2B2Bu, 2.0f, DOG_LINE_CAP_ROUND);
  }

  if (pose->fx.bark > 0.04f) {
    char txt[8];
    int len = 0;
    for (const char *p = b->word; *p && len < 6; p++) txt[len++] = *p;
    txt[len++] = '!'; txt[len] = '\0';
    float s = mixf(0.42f, 1.0f, smoothf(pose->fx.bark, 0.04f, 0.45f));
    float boil = (float)pose->fx.boil * 19.0f, gap = 2.6f;
    float totalW = -gap;
    for (int i = 0; i < len; i++) totalW += find_glyph(txt[i])->w + gap;
    float rx = (totalW * 0.5f + 10.0f) * s, ry = 13.0f * s;
    float faceSide = clampf((rig->hz.x / b->headScale) * 1.4f, -1.0f, 1.0f);
    float bx = head2d.x + faceSide * 24.0f, by = head2d.y - 54.0f;

    c->set_alpha(c, smoothf(pose->fx.bark, 0.04f, 0.35f));
    draw_cloud(c, bx - faceSide * 6.0f * s, by + ry + 10.0f * s, 2.6f * s, 2.2f * s, 4.1f + boil, 1.5f * s);
    draw_cloud(c, bx - faceSide * 2.5f * s, by + ry + 4.4f * s, 4.2f * s, 3.2f * s, 1.3f + boil, 1.8f * s);
    draw_cloud(c, bx, by, rx, ry, 0.6f + boil, 2.5f * s);

    float cursor = bx - totalW * 0.5f * s;
    for (int ci = 0; ci < len; ci++) {
      const GlyphDef *gd = find_glyph(txt[ci]);
      float tilt = (((ci & 1) ? 4.0f : -4.0f) + sinf((float)(ci * 7) + boil) * 2.0f) * DEG_F;
      float ct = cosf(tilt), st = sinf(tilt);
      for (int si = 0; si < gd->strokes; si++) {
        c->begin_path(c);
        for (int pi = 0; pi < gd->pts[si]; pi++) {
          float lx = (gd->xy[si][pi][0] - gd->w * 0.5f) * s;
          float ly = (gd->xy[si][pi][1] - 5.0f) * s;
          float px = cursor + gd->w * 0.5f * s + lx * ct - ly * st;
          float py = by + lx * st + ly * ct;
          if (pi == 0) c->move_to(c, px, py); else c->line_to(c, px, py);
        }
        c->stroke(c, COL_INK, 2.2f * s, DOG_LINE_CAP_ROUND);
      }
      cursor += (gd->w + gap) * s;
    }
  }
  c->restore(c);
}

/* ============================================================================
 * 6. Public 3D Dog Renderer (dog_render)
 * ============================================================================ */
void dog_pose_rest(DogPose *p) {
  memset(p, 0, sizeof(*p));
  p->root.squash = 1.0f;
  p->pelvis.y = 27.0f; p->pelvis.z = -16.0f;
  p->chest.y  = 28.5f; p->chest.z  =  14.0f;
  p->head.y   = 52.0f; p->head.z   =  23.0f;
  p->legFL.x =  9.5f; p->legFL.z =  17.0f;
  p->legFR.x = -9.5f; p->legFR.z =  17.0f;
  p->legBL.x =  9.8f; p->legBL.z = -17.0f;
  p->legBR.x = -9.8f; p->legBR.z = -17.0f;
  p->tail.lift = 45.0f * DEG_F;
  p->tail.curlUp = 50.0f * DEG_F;
  p->tail.wave = 0.06f;
  p->tail.ground = 1.0f;
  p->eyes.open = 1.0f;
  p->shadow.alpha = 1.0f;
  p->shadow.scale = 1.0f;
}

void dog_render(DogCanvas *c, const DogPose *source, DogBreedId breed_id,
                float x, float y, float scale, double time_sec, bool festive) {
  init_trig_tables();
  if (breed_id < 0 || breed_id >= DOG_BREED_COUNT) breed_id = DOG_BREED_CORGI;
  const BreedCfg *b = &BREEDS[breed_id];

  /* Adapt pose for corgi short-leg / long-body & breed tail profile */
  DogPose pose = *source;
  float standFactor = smoothf(source->pelvis.y, 12.0f, 22.0f);
  if (b->lLow > 0.0f) {
    float dy = -b->lLow * standFactor;
    float dz =  b->lLong * standFactor;
    float legDz = dz * 0.88f;
    pose.pelvis.y += dy; pose.pelvis.z -= dz;
    pose.chest.y  += dy; pose.chest.z  += dz;
    pose.head.y   += dy; pose.head.z   += dz;
    pose.legFL.z  += legDz; pose.legFR.z += legDz;
    pose.legBL.z  -= legDz; pose.legBR.z -= legDz;
  }
  float raisedW = smoothf(source->tail.lift, 0.0f, 35.0f * DEG_F);
  pose.tail.lift   = source->tail.lift   + raisedW * (b->tailLift   - 45.0f * DEG_F);
  pose.tail.curlUp = source->tail.curlUp + raisedW * (b->tailCurlUp - 50.0f * DEG_F);

  DogRigSolved rig;
  solve_rig(&pose, b, &rig);
  build_ellipsoids(&rig, &pose, b, time_sec);
  build_sdf(&rig, b);

  ScarfGeom scarf;
  if (festive) build_scarf_geom(&rig, &pose, b, time_sec, &scarf);

  c->save(c);
  c->translate(c, x, y);
  c->scale(c, scale, scale);

  draw_shadow(c, &pose);

  extract_contours(totalGrid, 3.2f, 5, 0, 0, gW - 1, gH - 1, &s_outline_loops);
  trace_smooth_loops(c, &s_outline_loops);
  c->fill(c, COL_STICKER);

  if (festive) {
    draw_scarf_layer(c, &scarf, 0);
    draw_festive_hat(c, &rig, b, true);
  }

  extract_contours(totalGrid, 0.0f, 1, 0, 0, gW - 1, gH - 1, &s_body_loops);
  trace_smooth_loops(c, &s_body_loops);
  c->fill(c, b->fur);

  paint_dog_markings(c, &rig, &pose, b, time_sec, festive ? &scarf : NULL);
  draw_eyes(c, &rig, &pose, b, scale);
  draw_self_occlusion_rim(c, &rig, b, scale);

  if (festive) {
    float hatY = b->skull[1] * 0.84f + 4.5f;
    float hatDepth = project_pt(rig_hp(&rig, 0.0f, hatY, 1.2f)).depth;
    draw_festive_hat(c, &rig, b, false);
    if (b->earType != EAR_FLOPPY) {
      const EarSeg *es[2] = { rig.earL, rig.earR };
      int ec[2] = { rig.earLCount, rig.earRCount };
      for (int ei = 0; ei < 2; ei++) {
        const EarSeg *mid = &es[ei][ec[ei] >> 1];
        float ed = project_pt(rig_hp(&rig, mid->x, mid->y, mid->z)).depth;
        if (ed > hatDepth + 1.2f) {
          c->save(c);
          trace_smooth_loops(c, &s_body_loops);
          c->clip(c);
          paint_single_ear(c, &rig, b, es[ei], ec[ei]);
          c->restore(c);
        }
      }
    }
  }

  draw_fx(c, &rig, &pose, b, festive);
  c->restore(c);
}

/* ============================================================================
 * 7. Desktop Pet Controller (Smooth Chase, Gait, Gestures, Pointer Clearance)
 * ============================================================================ */
static float rand01(uint32_t *state) {
  uint32_t x = *state ? *state : 0x9E3779B9u;
  x ^= x << 13; x ^= x >> 17; x ^= x << 5;
  *state = x;
  return (float)(x & 0x00FFFFFFu) / 16777216.0f;
}

static void step_leg_sample(float phase, float stride, float duty, float liftH,
                            float *oz, float *oy, float *ocurl) {
  float p = phase - floorf(phase);
  float half = (stride * duty) * 0.5f;
  if (p < duty) {
    *oz = half - stride * p; *oy = 0.0f; *ocurl = 0.0f;
    return;
  }
  float w = (p - duty) / (1.0f - duty);
  float s = sinf(PI_F * powf(w, 0.85f));
  *oz = mixf(-half, half, smoothf(w, 0.0f, 1.0f));
  *oy = liftH * powf(maxf(0.0f, s), 1.25f);
  *ocurl = powf(maxf(0.0f, sinf(PI_F * powf(w, 0.7f))), 2.0f);
}

static void lerp_pose(const DogPose *a, const DogPose *b, float t, DogPose *out) {
  *out = *b;
  out->root.x      = mixf(a->root.x,      b->root.x,      t);
  out->root.y      = mixf(a->root.y,      b->root.y,      t);
  out->root.z      = mixf(a->root.z,      b->root.z,      t);
  out->root.yaw    = a->root.yaw   + wrap_angle(b->root.yaw   - a->root.yaw)   * t;
  out->root.pitch  = a->root.pitch + wrap_angle(b->root.pitch - a->root.pitch) * t;
  out->root.roll   = a->root.roll  + wrap_angle(b->root.roll  - a->root.roll)  * t;
  out->root.pivotY = mixf(a->root.pivotY, b->root.pivotY, t);
  out->root.squash = mixf(a->root.squash, b->root.squash, t);

  out->pelvis.x = mixf(a->pelvis.x, b->pelvis.x, t);
  out->pelvis.y = mixf(a->pelvis.y, b->pelvis.y, t);
  out->pelvis.z = mixf(a->pelvis.z, b->pelvis.z, t);
  out->pelvis.roll = mixf(a->pelvis.roll, b->pelvis.roll, t);

  out->chest.x = mixf(a->chest.x, b->chest.x, t);
  out->chest.y = mixf(a->chest.y, b->chest.y, t);
  out->chest.z = mixf(a->chest.z, b->chest.z, t);
  out->chest.roll = mixf(a->chest.roll, b->chest.roll, t);

  out->head.x = mixf(a->head.x, b->head.x, t);
  out->head.y = mixf(a->head.y, b->head.y, t);
  out->head.z = mixf(a->head.z, b->head.z, t);
  out->head.yaw = a->head.yaw + wrap_angle(b->head.yaw - a->head.yaw) * t;
  out->head.pitch = mixf(a->head.pitch, b->head.pitch, t);
  out->head.roll = mixf(a->head.roll, b->head.roll, t);

  out->earL.pitch = mixf(a->earL.pitch, b->earL.pitch, t);
  out->earL.splay = mixf(a->earL.splay, b->earL.splay, t);
  out->earR.pitch = mixf(a->earR.pitch, b->earR.pitch, t);
  out->earR.splay = mixf(a->earR.splay, b->earR.splay, t);

  out->legFL.x = mixf(a->legFL.x, b->legFL.x, t); out->legFL.y = mixf(a->legFL.y, b->legFL.y, t);
  out->legFL.z = mixf(a->legFL.z, b->legFL.z, t); out->legFL.curl = mixf(a->legFL.curl, b->legFL.curl, t);
  out->legFR.x = mixf(a->legFR.x, b->legFR.x, t); out->legFR.y = mixf(a->legFR.y, b->legFR.y, t);
  out->legFR.z = mixf(a->legFR.z, b->legFR.z, t); out->legFR.curl = mixf(a->legFR.curl, b->legFR.curl, t);
  out->legBL.x = mixf(a->legBL.x, b->legBL.x, t); out->legBL.y = mixf(a->legBL.y, b->legBL.y, t);
  out->legBL.z = mixf(a->legBL.z, b->legBL.z, t); out->legBL.curl = mixf(a->legBL.curl, b->legBL.curl, t);
  out->legBR.x = mixf(a->legBR.x, b->legBR.x, t); out->legBR.y = mixf(a->legBR.y, b->legBR.y, t);
  out->legBR.z = mixf(a->legBR.z, b->legBR.z, t); out->legBR.curl = mixf(a->legBR.curl, b->legBR.curl, t);

  out->tail.lift = mixf(a->tail.lift, b->tail.lift, t);
  out->tail.side = mixf(a->tail.side, b->tail.side, t);
  out->tail.curlUp = mixf(a->tail.curlUp, b->tail.curlUp, t);
  out->tail.curlSide = mixf(a->tail.curlSide, b->tail.curlSide, t);
  out->tail.ground = mixf(a->tail.ground, b->tail.ground, t);

  out->eyes.open = mixf(a->eyes.open, b->eyes.open, t);
  out->eyes.lookX = mixf(a->eyes.lookX, b->eyes.lookX, t);
  out->eyes.lookY = mixf(a->eyes.lookY, b->eyes.lookY, t);
  out->eyes.happy = mixf(a->eyes.happy, b->eyes.happy, t);
  out->mouth.open = mixf(a->mouth.open, b->mouth.open, t);
  out->mouth.pant = mixf(a->mouth.pant, b->mouth.pant, t);
  out->shadow.alpha = mixf(a->shadow.alpha, b->shadow.alpha, t);
  out->shadow.scale = mixf(a->shadow.scale, b->shadow.scale, t);
  out->fx.zzz = mixf(a->fx.zzz, b->fx.zzz, t);
  out->fx.hearts = mixf(a->fx.hearts, b->fx.hearts, t);
  out->fx.bark = mixf(a->fx.bark, b->fx.bark, t);
}

static void switch_state(DogAppState *st, DogMotionState next, float blend_dur) {
  if (st->state == next) return;
  if (st->has_pose) {
    st->prev_pose = st->cur_pose;
    st->blend_t = 0.0f;
    st->blend_dur = blend_dur > 0.02f ? blend_dur : 0.2f;
  }
  st->state = next;
  st->state_t = 0.0;
}

static bool detect_circle_gesture(DogAppState *st, float x, float y, double now_sec) {
  if (st->trail_len > 0) {
    DogTrailPoint last = st->trail[st->trail_len - 1];
    if (now_sec - last.t > 0.24) st->trail_len = 0;
    else if (hypot2f(x - last.x, y - last.y) < 5.0f) return false;
  }
  if (st->trail_len >= 64) {
    memmove(&st->trail[0], &st->trail[1], 63 * sizeof(DogTrailPoint));
    st->trail_len = 63;
  }
  st->trail[st->trail_len++] = (DogTrailPoint){ x, y, now_sec };
  while (st->trail_len > 0 && now_sec - st->trail[0].t > 1.55) {
    memmove(&st->trail[0], &st->trail[1], (size_t)(--st->trail_len) * sizeof(DogTrailPoint));
  }
  if (st->trail_len < 6) return false;
  float left = x, right = x, top = y, bottom = y, length = 0.0f, area = 0.0f;
  for (int i = st->trail_len - 2; i >= 0; i--) {
    DogTrailPoint a = st->trail[i], b = st->trail[i + 1];
    left = minf(left, a.x); right = maxf(right, a.x);
    top = minf(top, a.y); bottom = maxf(bottom, a.y);
    length += hypot2f(b.x - a.x, b.y - a.y);
    area += (a.x - x) * (b.y - y) - (a.y - y) * (b.x - x);
    float w = right - left, h = bottom - top, span = maxf(w, h);
    if (minf(w, h) > 45.0f && minf(w, h) > 0.52f * span && now_sec - a.t > 0.18 &&
        hypot2f(x - a.x, y - a.y) < 0.32f * span && fabsf(area) > 1.1f * w * h &&
        length < 4.4f * span) {
      st->trail_len = 0;
      return true;
    }
  }
  return false;
}

void dog_state_init(DogAppState *st, float x, float y, float scale,
                    DogBreedId breed, DogSkinId skin, float view_w, float view_h, double now_sec) {
  memset(st, 0, sizeof(*st));
  st->breed = breed;
  st->skin = skin;
  st->scale = scale > 0.1f ? scale : 0.78f;
  st->view_w = view_w > 100.0f ? view_w : 1920.0f;
  st->view_h = view_h > 100.0f ? view_h : 1080.0f;
  float modelScale = st->scale * 0.93f;
  st->yaw = -PI_F * 0.25f;
  st->x = x - sinf(st->yaw) * 44.0f * modelScale;
  st->y = y - cosf(st->yaw) * 44.0f * modelScale * SIN_E;
  st->draw_x = st->x;
  st->draw_y = st->y;
  st->ptr_x = st->last_ptr_x = x;
  st->ptr_y = st->last_ptr_y = y;
  st->tilt_dir = 1.0f;
  st->last_move_sec = now_sec - 10.0;
  st->next_blink_sec = now_sec + 1.65;
  st->blink_start_sec = -100.0;
  st->released_sec = -100.0;
  st->roll_until_sec = -100.0;
  st->last_circle_sec = -100.0;
  st->rng_state = 0x51A7F31Du;
  st->state = DOG_STATE_IDLE;
  dog_pose_rest(&st->cur_pose);
  st->prev_pose = st->cur_pose;
  st->has_pose = true;
}

void dog_state_set_bounds(DogAppState *st, float view_w, float view_h) {
  if (view_w > 100.0f) st->view_w = view_w;
  if (view_h > 100.0f) st->view_h = view_h;
}

void dog_state_input(DogAppState *st, float x, float y, DogBreedId breed, DogSkinId skin,
                     float scale, DogInputAction action, float scroll_dx, float scroll_dy, double now_sec) {
  st->breed = breed;
  st->skin = skin;
  if (scale > 0.1f) st->scale = scale;

  x = clampf(x, 0.0f, st->view_w);
  y = clampf(y, 0.0f, st->view_h);
  float travel = hypot2f(x - st->last_ptr_x, y - st->last_ptr_y);
  if (travel >= 2.0f || action != DOG_ACTION_NONE) {
    if (now_sec - st->last_move_sec > 0.55) st->tilt_dir = (x < st->last_ptr_x) ? -1.0f : 1.0f;
    st->last_move_sec = now_sec;
    st->last_ptr_x = x;
    st->last_ptr_y = y;
    st->idle_sec = 0.0;
  }
  st->ptr_x = x;
  st->ptr_y = y;

  if (action != DOG_ACTION_NONE) st->trail_len = 0;

  if (action == DOG_ACTION_DRAG) {
    if (!st->held) {
      st->released_sec = -100.0;
      if (st->state == DOG_STATE_SPIN || st->state == DOG_STATE_SLEEP ||
          st->state == DOG_STATE_LIEDOWN || st->state == DOG_STATE_SIT) {
        switch_state(st, DOG_STATE_IDLE, 0.16f);
      }
      st->held = true;
    }
  } else if (action == DOG_ACTION_DROP) {
    st->held = false;
    st->released_sec = now_sec;
  } else if (action == DOG_ACTION_SCROLL) {
    float s = fabsf(scroll_dy) >= fabsf(scroll_dx) ? scroll_dy : scroll_dx;
    if (fabsf(s) > 0.1f && !st->held && st->state != DOG_STATE_SPIN) {
      st->roll_vel = (s > 0.0f ? 1.0f : -1.0f) * 2.2f;
      st->roll_until_sec = now_sec + 0.35;
      if (st->state != DOG_STATE_ROLL) {
        st->roll_phase = 0.0f;
        switch_state(st, DOG_STATE_ROLL, 0.14f);
      }
    }
  } else if (action == DOG_ACTION_LEFT || action == DOG_ACTION_RIGHT || action == DOG_ACTION_BOTH) {
    if (!st->held && st->state != DOG_STATE_SPIN) {
      if (st->state == DOG_STATE_SLEEP || st->state == DOG_STATE_LIEDOWN || st->state == DOG_STATE_SIT)
        switch_state(st, DOG_STATE_IDLE, 0.14f);
      st->paw_active = true;
      st->paw_side = (int)action;
      st->paw_t = 0.0f;
    }
  } else if (!st->held && now_sec > st->last_circle_sec + 1.2) {
    if (detect_circle_gesture(st, x, y, now_sec)) {
      st->last_circle_sec = now_sec;
      st->spin_t = 0.0f;
      switch_state(st, DOG_STATE_SPIN, 0.12f);
    }
  }
}

void dog_state_step(DogAppState *st, float dt, double now_sec) {
  dt = clampf(dt, 0.001f, 0.05f);
  const BreedCfg *b = &BREEDS[st->breed];
  float modelScale = st->scale * 0.93f;
  float reach = 42.0f * modelScale;

  st->state_t += dt;
  st->idle_sec += dt;

  /* 1. Wake up from sit/sleep on cursor motion */
  bool sleeping_or_sit = (st->state == DOG_STATE_SIT || st->state == DOG_STATE_LIEDOWN || st->state == DOG_STATE_SLEEP);
  if (sleeping_or_sit && st->idle_sec < 0.15) {
    if (st->state == DOG_STATE_SLEEP || st->state == DOG_STATE_LIEDOWN)
      switch_state(st, DOG_STATE_WAKE, 0.14f);
    else
      switch_state(st, DOG_STATE_IDLE, 0.18f);
  }

  /* 2. State transitions */
  if (st->state == DOG_STATE_WAKE && st->state_t > 0.75) {
    switch_state(st, DOG_STATE_IDLE, 0.16f);
  } else if (st->state == DOG_STATE_ROLL) {
    st->roll_phase += st->roll_vel * dt;
    if (now_sec > st->roll_until_sec && fabsf(st->roll_phase - floorf(st->roll_phase + 0.5f)) < 0.12f) {
      switch_state(st, DOG_STATE_IDLE, 0.22f);
    }
  } else if (st->state == DOG_STATE_SPIN) {
    st->spin_t += dt / 1.35f;
    if (st->spin_t >= 1.0f) switch_state(st, DOG_STATE_IDLE, 0.18f);
  } else if (!st->held && !st->paw_active) {
    if (st->state == DOG_STATE_IDLE && st->speed < 10.0f && st->idle_sec > 1.8)
      switch_state(st, DOG_STATE_SIT, 0.34f);
    else if (st->state == DOG_STATE_SIT && st->idle_sec > 5.5)
      switch_state(st, DOG_STATE_LIEDOWN, 0.28f);
    else if (st->state == DOG_STATE_LIEDOWN && st->state_t > 0.85)
      switch_state(st, DOG_STATE_SLEEP, 0.24f);
  }

  /* 3. Movement & turning */
  bool canMove = (st->state == DOG_STATE_IDLE || st->state == DOG_STATE_WALK || st->state == DOG_STATE_RUN);
  if (canMove) {
    float dx = st->ptr_x - st->x;
    float dy = (st->ptr_y - st->y) / SIN_E;
    float dist = hypot2f(dx, dy);
    if (dist > 18.0f) {
      float desiredYaw = atan2f(dx, dy);
      float diff = wrap_angle(desiredYaw - st->yaw);
      st->yaw = wrap_angle(st->yaw + clampf(diff, -11.0f * dt, 11.0f * dt));
    }
    float goalX = clampf(st->ptr_x - sinf(st->yaw) * reach, 44.0f * modelScale, st->view_w - 44.0f * modelScale);
    float goalY = clampf(st->ptr_y - cosf(st->yaw) * reach * SIN_E, 60.0f * modelScale, st->view_h - 18.0f * modelScale);
    float gx = goalX - st->x, gy = goalY - st->y, gap = hypot2f(gx, gy);
    if (gap > 3.5f) {
      float prevX = st->x, prevY = st->y;
      float rate = st->held ? 9.5f : (gap > 95.0f ? 7.8f : 4.8f);
      float k = 1.0f - expf(-dt * rate);
      st->x += gx * k; st->y += gy * k;
      float stepDist = hypot2f(st->x - prevX, (st->y - prevY) / SIN_E) / modelScale;
      float instSpeed = stepDist / dt;
      st->speed += (instSpeed - st->speed) * (1.0f - expf(-dt * 11.0f));
      float legScale = b->lLow > 0.0f ? 0.76f : 1.0f;
      float strideLen = mixf(32.0f, 54.0f, smoothf(st->speed, 115.0f, 200.0f)) * legScale;
      st->gait_phase = fmodf(st->gait_phase + clampf(stepDist / strideLen, 0.0f, dt * 3.4f), 1.0f);
    } else {
      st->speed *= expf(-dt * 10.0f);
    }
    if (st->speed > 130.0f && !st->held) st->state = DOG_STATE_RUN;
    else if (st->speed > 16.0f) st->state = DOG_STATE_WALK;
    else st->state = DOG_STATE_IDLE;
  } else {
    st->speed *= expf(-dt * 10.0f);
  }

  /* Continuous integrated wag phase (zero frequency-jump jitter) */
  float walkW = smoothf(st->speed, 14.0f, 52.0f);
  float runW  = smoothf(st->speed, 115.0f, 200.0f);
  float wagRate = st->state == DOG_STATE_SLEEP ? 1.4f
                : st->state == DOG_STATE_SIT   ? 5.8f
                : mixf(5.2f, 8.8f, maxf(walkW, st->attention));
  st->wag_phase = fmodf(st->wag_phase + dt * wagRate, TAU_F);

  /* Drag stretch envelope */
  st->stretch_g = approachf(st->stretch_g, st->held ? 1.0f : 0.0f, 12.0f, dt);

  /* Paw click overlay timer */
  if (st->paw_active) {
    st->paw_t += dt / 0.58f;
    if (st->paw_t >= 1.0f) { st->paw_active = false; st->paw_t = 0.0f; }
  }

  /* 4. Build target pose */
  DogPose p;
  dog_pose_rest(&p);
  float t = (float)now_sec;
  float breathe = 0.5f - 0.5f * cosf(t * 2.8f);
  float wag = sinf(st->wag_phase), wagLag = sinf(st->wag_phase - 0.55f);

  if (st->state == DOG_STATE_SLEEP || st->state == DOG_STATE_LIEDOWN) {
    p.pelvis.x = 2.0f; p.pelvis.y = 11.5f + 1.0f * breathe; p.pelvis.z = -15.0f; p.pelvis.roll = 0.04f;
    p.chest.x = -1.0f; p.chest.y = 12.2f + 1.3f * breathe; p.chest.z = 6.0f; p.chest.roll = -0.02f;
    p.head.x = 4.0f; p.head.y = 20.5f + 0.6f * (0.5f - 0.5f * cosf(t * 2.8f - 0.5f)); p.head.z = 22.0f;
    p.head.yaw = 24.0f * DEG_F; p.head.pitch = 11.0f * DEG_F; p.head.roll = 8.0f * DEG_F;
    p.legFL.x =  12.0f; p.legFL.y = 0.0f; p.legFL.z = 38.0f; p.legFL.curl = 0.1f;
    p.legFR.x =  -9.0f; p.legFR.y = 0.0f; p.legFR.z = 36.0f; p.legFR.curl = 0.1f;
    p.legBL.x =  18.0f; p.legBL.y = 0.0f; p.legBL.z = -8.0f; p.legBL.curl = 0.4f;
    p.legBR.x = -17.0f; p.legBR.y = 0.0f; p.legBR.z = -9.0f; p.legBR.curl = 0.4f;
    p.tail.lift = -6.0f * DEG_F;
    p.tail.side = 70.0f * DEG_F;
    p.tail.curlUp = 10.0f * DEG_F;
    p.tail.curlSide = 65.0f * DEG_F + 10.0f * DEG_F * sinf(t * 1.4f);
    p.eyes.open = (st->state == DOG_STATE_SLEEP) ? 0.0f : 0.25f;
    p.root.squash = 1.0f + 0.035f * breathe;
    p.earL.splay = 0.28f * bumpf(fmodf(t * 0.24f, 1.0f), 0.7f, 0.04f);
    p.shadow.scale = 1.05f;
    p.fx.zzz = (st->state == DOG_STATE_SLEEP) ? 1.0f : smoothf((float)st->state_t, 0.5f, 0.85f);
    p.fx.phase = fmodf(t * 0.28f, 1.0f);
  } else if (st->state == DOG_STATE_SIT) {
    p.pelvis.x = 0.0f; p.pelvis.y = 14.5f; p.pelvis.z = -7.0f; p.pelvis.roll = 0.0f;
    p.chest.x = 0.0f; p.chest.y = 33.5f + 1.0f * breathe; p.chest.z = 4.0f; p.chest.roll = 0.0f;
    p.head.x = 0.0f; p.head.y = 61.5f + 1.2f * breathe; p.head.z = 12.0f;
    p.head.yaw = 10.0f * DEG_F * sinf(t * 0.9f); p.head.pitch = -3.0f * DEG_F; p.head.roll = 9.0f * DEG_F * sinf(t * 0.7f);
    p.legFL.x =   7.4f; p.legFL.y = 0.0f; p.legFL.z = 18.0f; p.legFL.curl = 0.0f;
    p.legFR.x =  -7.4f; p.legFR.y = 0.0f; p.legFR.z = 18.0f; p.legFR.curl = 0.0f;
    p.legBL.x =  15.5f; p.legBL.y = 0.0f; p.legBL.z =  7.0f; p.legBL.curl = 0.0f;
    p.legBR.x = -15.5f; p.legBR.y = 0.0f; p.legBR.z =  7.0f; p.legBR.curl = 0.0f;
    p.tail.lift = 0.0f;
    p.tail.side = 54.0f * DEG_F + 18.0f * DEG_F * wag;
    p.tail.curlSide = -28.0f * DEG_F + 20.0f * DEG_F * wagLag;
    p.eyes.happy = (st->breed == DOG_BREED_GOLDEN) ? 0.45f : 0.22f + 0.15f * (0.5f + 0.5f * sinf(t * 1.3f));
    p.earL.splay = 0.08f + 0.06f * sinf(t * 2.2f);
    p.earR.splay = 0.08f - 0.06f * sinf(t * 2.2f);
  } else if (st->state == DOG_STATE_WAKE) {
    float u = clampf((float)st->state_t / 0.75f, 0.0f, 1.0f);
    float bow = sinf(u * PI_F);
    p.pelvis.y += 4.5f * bow;
    p.chest.y  -= 13.0f * bow;
    p.head.y   -= 18.0f * bow;
    p.head.pitch -= 12.0f * DEG_F * bow;
    p.legFL.z += 18.0f * bow;
    p.legFR.z += 18.0f * bow;
    p.tail.lift += 28.0f * DEG_F * bow;
    p.tail.side = 20.0f * DEG_F * wag;
    p.mouth.open = 0.6f * bow;
    p.mouth.pant = 0.3f;
  } else if (st->state == DOG_STATE_ROLL) {
    p.root.pivotY = 22.0f;
    p.root.pitch = st->roll_phase * TAU_F;
    p.pelvis.y = 18.0f; p.pelvis.z = -10.0f;
    p.chest.y  = 26.0f; p.chest.z  =   0.0f;
    p.head.y   = 21.0f; p.head.z   =  14.0f; p.head.pitch = 32.0f * DEG_F;
    p.legFL.x =  7.0f; p.legFL.y = 3.0f; p.legFL.z =  6.0f; p.legFL.curl = 1.0f;
    p.legFR.x = -7.0f; p.legFR.y = 3.0f; p.legFR.z =  6.0f; p.legFR.curl = 1.0f;
    p.legBL.x =  9.0f; p.legBL.y = 2.0f; p.legBL.z = -2.0f; p.legBL.curl = 1.0f;
    p.legBR.x = -9.0f; p.legBR.y = 2.0f; p.legBR.z = -2.0f; p.legBR.curl = 1.0f;
    p.tail.lift = -105.0f * DEG_F; p.tail.curlUp = -90.0f * DEG_F; p.tail.ground = 0.0f;
    p.earL.pitch = p.earR.pitch = 1.4f;
  } else if (st->state == DOG_STATE_SPIN) {
    float u = clampf(st->spin_t, 0.0f, 1.0f);
    p.root.yaw += u * TAU_F * 2.0f;
    p.root.y = 10.0f * sinf(u * PI_F);
    p.earL.splay = p.earR.splay = 0.55f * sinf(u * PI_F);
    p.eyes.happy = sinf(u * PI_F);
    p.mouth.open = 0.5f * sinf(u * PI_F);
    p.mouth.pant = 1.0f;
    p.tail.side = 30.0f * DEG_F * wag;
  } else {
    /* IDLE / WALK / RUN (exact four_dogs.html gait + clearBelly paw separation) */
    float ph = st->gait_phase;
    float legScale = b->lLow > 0.0f ? 0.76f : 1.0f;
    const float wOff[4] = { 0.25f, 0.75f, 0.0f, 0.5f }; /* FL, FR, BL, BR */
    const float rOff[4] = { 0.52f, 0.44f, 0.0f, 0.08f };
    const float sideS[4] = { 1.0f, -1.0f, 1.0f, -1.0f };
    float lz[4], ly[4], lc[4], lx[4];
    for (int i = 0; i < 4; i++) {
      bool isF = i < 2;
      float wz, wy, wc, rz, ry, rc;
      step_leg_sample(ph - wOff[i], 32.0f * legScale, 0.62f, (isF ? 9.5f : 8.2f) * legScale, &wz, &wy, &wc);
      step_leg_sample(ph - rOff[i], 54.0f * legScale, 0.32f, (isF ? 12.5f : 11.0f) * legScale, &rz, &ry, &rc);
      float baseZ = isF ? mixf(17.5f, 22.0f, runW) : mixf(-17.5f, -18.5f, runW);
      lz[i] = baseZ + mixf(wz, rz, runW) * walkW;
      ly[i] = mixf(wy, ry, runW) * walkW;
      lc[i] = 0.8f * mixf(wc, rc, runW) * walkW;
      lx[i] = sideS[i] * mixf(9.4f, isF ? 8.4f : 9.4f, runW);
    }
    p.legFL.x = lx[0]; p.legFL.y = ly[0]; p.legFL.z = lz[0]; p.legFL.curl = lc[0];
    p.legFR.x = lx[1]; p.legFR.y = ly[1]; p.legFR.z = lz[1]; p.legFR.curl = lc[1];
    p.legBL.x = lx[2]; p.legBL.y = ly[2]; p.legBL.z = lz[2]; p.legBL.curl = lc[2];
    p.legBR.x = lx[3]; p.legBR.y = ly[3]; p.legBR.z = lz[3]; p.legBR.curl = lc[3];

    float bounce = cosf(ph * TAU_F * 2.0f - 0.6f);
    float gallop = cosf(ph * TAU_F - 0.35f);
    p.pelvis.y += 0.9f * breathe * (1.0f - walkW) + walkW * mixf(1.4f * bounce, 4.2f * gallop, runW);
    p.chest.y  += 1.2f * breathe * (1.0f - walkW) + walkW * mixf(1.4f * cosf(ph * TAU_F * 2.0f - 1.1f), 4.6f * cosf(ph * TAU_F - 0.1f), runW);
    p.pelvis.z -= 4.5f * gallop * runW;
    p.chest.z  += 4.5f * gallop * runW;
    p.head.y   += 1.3f * breathe * (1.0f - walkW) + walkW * mixf(1.2f * bounce, 3.2f * gallop, runW) - 3.5f * runW;
    p.head.z   += 4.0f * runW + 3.5f * gallop * runW;
    p.head.pitch += (5.0f * DEG_F - 5.0f * DEG_F * gallop) * runW;

    float wagAmp = mixf(16.0f, 24.0f, walkW) * DEG_F;
    p.tail.side = wag * wagAmp;
    p.tail.curlSide = wagLag * wagAmp * 1.1f;
    p.tail.lift += 8.0f * DEG_F * runW;
    p.pelvis.x += (b->isCorgi ? 1.8f : 0.9f) * wag * (1.0f - runW * 0.4f);
    if (b->isCorgi) p.pelvis.roll += 4.5f * DEG_F * wag * (1.0f - runW * 0.5f);

    float earBounce = 0.5f + 0.5f * cosf(ph * TAU_F * 2.0f - 0.5f);
    p.earL.pitch = p.earR.pitch = mixf(0.05f, 0.55f, runW) + 0.15f * earBounce * walkW;
    p.earL.splay = p.earR.splay = mixf(0.06f, 0.42f, runW) + 0.16f * earBounce * walkW;
    p.shadow.scale = 1.0f - 0.08f * maxf(0.0f, gallop) * runW;
  }

  /* 5. Drag stretch overlay (reaching toward bowl / firecrackers!) */
  if (st->stretch_g > 0.01f) {
    float g = st->stretch_g;
    float reachH = clampf(14.0f / modelScale, 8.0f, 28.0f);
    p.pelvis.y = mixf(p.pelvis.y, 30.0f, g * 0.85f);
    p.pelvis.z = mixf(p.pelvis.z, -20.0f, g * 0.85f);
    p.chest.y  = mixf(p.chest.y,  22.0f + 0.8f * sinf(t * 5.0f), g * 0.85f);
    p.chest.z  = mixf(p.chest.z,  10.0f, g * 0.85f);
    p.head.y   = mixf(p.head.y,   52.0f + 0.8f * sinf(t * 5.0f), g * 0.85f);
    p.head.pitch = mixf(p.head.pitch, -8.0f * DEG_F, g);
    p.legFL.x = mixf(p.legFL.x,  6.2f, g); p.legFL.y = mixf(p.legFL.y, reachH, g); p.legFL.z = mixf(p.legFL.z, 36.0f, g);
    p.legFR.x = mixf(p.legFR.x, -6.2f, g); p.legFR.y = mixf(p.legFR.y, reachH, g); p.legFR.z = mixf(p.legFR.z, 36.0f, g);
    p.legBL.z -= 4.0f * g; p.legBR.z -= 4.0f * g;
    p.tail.lift = mixf(p.tail.lift, 68.0f * DEG_F, g * 0.8f);
    p.tail.side += 24.0f * DEG_F * g * sinf(st->wag_phase * 1.4f);
  }

  /* 6. Paw slam & bark click overlay */
  if (st->paw_active) {
    float u = st->paw_t;
    float raise = smoothf(u, 0.0f, 0.25f) * (1.0f - smoothf(u, 0.28f, 0.42f));
    float slam  = smoothf(u, 0.36f, 0.44f) * (1.0f - smoothf(u, 0.65f, 1.0f));
    float barkW = smoothf(u, 0.12f, 0.26f) * (1.0f - smoothf(u, 0.66f, 0.94f));
    if (st->paw_side == 1 || st->paw_side == 3) {
      p.legFL.y += 40.0f * raise; p.legFL.z += 12.0f * raise + 15.0f * slam; p.legFL.x += 10.0f * raise;
      if (u >= 0.40f) p.fx.impactL = powf(clampf(1.0f - (u - 0.40f) / 0.35f, 0.0f, 1.0f), 1.4f);
    }
    if (st->paw_side == 2 || st->paw_side == 3) {
      p.legFR.y += 40.0f * raise; p.legFR.z += 12.0f * raise + 15.0f * slam; p.legFR.x -= 10.0f * raise;
      if (u >= 0.40f) p.fx.impactR = powf(clampf(1.0f - (u - 0.40f) / 0.35f, 0.0f, 1.0f), 1.4f);
    }
    p.chest.y += 6.0f * raise - 5.0f * slam;
    p.head.y  += 6.0f * raise - 3.0f * slam + 3.5f * barkW;
    p.head.pitch -= (st->breed == DOG_BREED_HUSKY ? 24.0f : 16.0f) * DEG_F * barkW;
    p.mouth.open = maxf(p.mouth.open, 0.82f * barkW);
    p.mouth.pant = 1.0f - barkW;
    p.eyes.happy = maxf(p.eyes.happy, barkW * 0.8f);
    p.fx.bark = barkW;
    p.fx.boil = ((int)(now_sec * 9.0)) % 3;
  }

  /* 7. Pointer attention, eye tracking, curious head tilt, blinking & panting (matches rig.js) */
  bool canTrack = (st->state == DOG_STATE_IDLE || st->state == DOG_STATE_WALK ||
                   st->state == DOG_STATE_RUN  || st->state == DOG_STATE_SIT);
  double idleSec = now_sec - st->last_move_sec;
  bool excited = st->held || idleSec < 0.24 || (now_sec - st->released_sec) < 0.78;
  float targetAtt = canTrack ? (excited ? 1.0f : 0.4f) : 0.0f;
  st->attention = approachf(st->attention, targetAtt, 8.0f, dt);

  if (now_sec >= st->next_blink_sec && canTrack) {
    st->blink_start_sec = now_sec;
    st->next_blink_sec = now_sec + 2.4 + 1.2 * rand01(&st->rng_state);
  }
  float blinkP = clampf((float)(now_sec - st->blink_start_sec) / 0.145f, 0.0f, 1.0f);
  float sb = sinf(PI_F * blinkP);
  p.eyes.open *= 1.0f - sb * sb;

  float pdx = st->ptr_x - st->x, pdy = st->ptr_y - st->y;
  float ptrYaw = atan2f(pdx, pdy / SIN_E);
  float relYaw = wrap_angle(ptrYaw - st->yaw - p.head.yaw);
  float latAtt = sinf(relYaw) * st->attention;
  st->eye_turn  = approachf(st->eye_turn,  latAtt, 30.0f, dt);
  st->head_turn = approachf(st->head_turn, latAtt, 10.0f, dt);

  float curiosity = smoothf((float)idleSec, 0.24f, 0.54f) * (1.0f - smoothf((float)idleSec, 0.96f, 1.51f));
  float targetTilt = (canTrack && !st->held) ? curiosity * st->tilt_dir : 0.0f;
  st->head_tilt = approachf(st->head_tilt, targetTilt, 9.0f, dt);

  if (canTrack) {
    p.eyes.lookX = clampf(p.eyes.lookX + 0.85f * st->eye_turn, -1.0f, 1.0f);
    p.eyes.lookY = clampf(p.eyes.lookY + 0.22f * st->attention, -1.0f, 1.0f);
    p.head.yaw  += 0.24f * st->head_turn;
    p.head.roll += 0.26f * st->head_tilt;
    p.head.pitch -= 0.12f * st->attention + 0.09f * fabsf(st->head_tilt);
    p.earL.splay += 0.22f * st->head_tilt;
    p.earR.splay -= 0.22f * st->head_tilt;
    if (!st->paw_active) {
      float pantW = smoothf(st->attention, 0.65f, 1.0f);
      float pantOpen = 0.37f + 0.035f * sinf(t * 10.0f);
      p.mouth.open = pantW * minf(0.42f, maxf(p.mouth.open, pantOpen));
      p.mouth.pant = pantW > 0.05f ? 1.0f : 0.0f;
    }
  }

  /* Release hearts after dragging */
  double sinceRel = now_sec - st->released_sec;
  if (sinceRel >= 0.0 && sinceRel < 0.85) {
    p.fx.hearts = sinf(PI_F * (float)(sinceRel / 0.85));
    p.fx.phase = fmodf(t * 0.45f, 1.0f);
  }

  p.root.yaw += st->yaw;

  /* 8. Blend on discrete state changes */
  if (st->blend_dur > 0.0f && st->blend_t < st->blend_dur) {
    st->blend_t += dt;
    float u = smoothf(st->blend_t, 0.0f, st->blend_dur);
    lerp_pose(&st->prev_pose, &p, u, &st->cur_pose);
  } else {
    st->cur_pose = p;
  }

  /* 9. Pointer clearance (keeps dog comfortably clear of bone/ingot/bowl/firecrackers & screen edges) */
  float centerH = 32.0f * modelScale;
  float centerX = st->x, centerY = st->y - centerH;
  float deltaX = centerX - st->ptr_x, deltaY = centerY - st->ptr_y;
  float distance = hypot2f(deltaX, deltaY);
  float clearance = st->held ? (28.0f + 54.0f * modelScale) : (34.0f + 58.0f * modelScale);
  float left = 41.0f * modelScale, right = st->view_w - left;
  float top  = 54.0f * modelScale, bottom = st->view_h - 45.0f * modelScale;
  float targetOX = 0.0f, targetOY = 0.0f;
  if (distance < clearance) {
    float trailX = st->x - st->ptr_x;
    float trailY = st->y - st->ptr_y - (st->held ? 10.0f : 0.0f);
    float angle = hypot2f(trailX, trailY) > 9.0f
      ? atan2f(trailY, trailX)
      : atan2f(-cosf(st->yaw), -sinf(st->yaw));
    bool fits = false;
    {
      float cx = st->ptr_x + clearance * cosf(angle), cy = st->ptr_y + clearance * sinf(angle);
      fits = (cx >= left && cx <= right && cy >= top && cy <= bottom);
    }
    if (!fits) {
      for (int si = 1; si <= 24; si++) {
        float off = (float)si * PI_F / 24.0f;
        float cx1 = st->ptr_x + clearance * cosf(angle + off), cy1 = st->ptr_y + clearance * sinf(angle + off);
        if (cx1 >= left && cx1 <= right && cy1 >= top && cy1 <= bottom) { angle += off; break; }
        float cx2 = st->ptr_x + clearance * cosf(angle - off), cy2 = st->ptr_y + clearance * sinf(angle - off);
        if (cx2 >= left && cx2 <= right && cy2 >= top && cy2 <= bottom) { angle -= off; break; }
      }
    }
    float w = smoothf(clearance - distance, 0.0f, 18.0f);
    targetOX = (clearance * cosf(angle) - deltaX) * w;
    targetOY = (clearance * sinf(angle) - deltaY) * w;
  }
  float cBlend = 1.0f - expf(-dt * (st->held ? 21.0f : 16.0f));
  st->clear_ox += (targetOX - st->clear_ox) * cBlend;
  st->clear_oy += (targetOY - st->clear_oy) * cBlend;
  st->draw_x = clampf(centerX + st->clear_ox, left, right);
  st->draw_y = clampf(centerY + st->clear_oy, top, bottom) + centerH;
}

/* ============================================================================
 * 8. Pointer Icon Artwork (Bone, Kibble Bowl, Gold Ingot, Bamboo Firecracker Stick)
 *    Coordinates match Pointer.swift with Y flipped (screen Y-down).
 * ============================================================================ */
static void add_round_rect_rot(DogCanvas *c, float cx, float cy, float w, float h, float r, float deg) {
  float rad = -deg * DEG_F; /* AppKit CCW -> screen Y-down */
  float co = cosf(rad), si = sinf(rad);
  float hw = w * 0.5f, hh = h * 0.5f;
  if (r > hw) r = hw; if (r > hh) r = hh;
  float k = r * 0.55228475f;
  /* Helper macro for rotating local (lx, ly) around (cx, cy) */
  #define RX(lx, ly) (cx + (lx) * co - (ly) * si)
  #define RY(lx, ly) (cy + (lx) * si + (ly) * co)
  c->move_to(c, RX(-hw + r, -hh), RY(-hw + r, -hh));
  c->line_to(c, RX( hw - r, -hh), RY( hw - r, -hh));
  c->cubic_to(c, RX(hw - r + k, -hh), RY(hw - r + k, -hh), RX(hw, -hh + r - k), RY(hw, -hh + r - k), RX(hw, -hh + r), RY(hw, -hh + r));
  c->line_to(c, RX( hw,  hh - r), RY( hw,  hh - r));
  c->cubic_to(c, RX(hw, hh - r + k), RY(hw, hh - r + k), RX(hw - r + k, hh), RY(hw - r + k, hh), RX(hw - r, hh), RY(hw - r, hh));
  c->line_to(c, RX(-hw + r,  hh), RY(-hw + r,  hh));
  c->cubic_to(c, RX(-hw + r - k, hh), RY(-hw + r - k, hh), RX(-hw, hh - r + k), RY(-hw, hh - r + k), RX(-hw, hh - r), RY(-hw, hh - r));
  c->line_to(c, RX(-hw, -hh + r), RY(-hw, -hh + r));
  c->cubic_to(c, RX(-hw, -hh + r - k), RY(-hw, -hh + r - k), RX(-hw + r - k, -hh), RY(-hw + r - k, -hh), RX(-hw + r, -hh), RY(-hw + r, -hh));
  c->close_path(c);
  #undef RX
  #undef RY
}

static void trace_bone_path(DogCanvas *c) {
  c->begin_path(c);
  c->move_to(c, -5.6f, -3.3f);
  for (int i = 0; i < 2; i++) {
    float s = i == 0 ? 1.0f : -1.0f;
    c->line_to(c,  5.6f * s, -3.3f * s);
    c->cubic_to(c,  7.5f * s, -3.3f * s,  7.0f * s, -7.4f * s, 10.8f * s, -7.4f * s);
    c->cubic_to(c, 13.2f * s, -7.4f * s, 15.0f * s, -5.6f * s, 15.0f * s, -3.3f * s);
    c->cubic_to(c, 15.0f * s, -1.4f * s, 13.4f * s, -1.0f * s, 13.4f * s,  0.0f);
    c->cubic_to(c, 13.4f * s,  1.0f * s, 15.0f * s,  1.4f * s, 15.0f * s,  3.3f * s);
    c->cubic_to(c, 15.0f * s,  5.6f * s, 13.2f * s,  7.4f * s, 10.8f * s,  7.4f * s);
    c->cubic_to(c,  7.0f * s,  7.4f * s,  7.5f * s,  3.3f * s,  5.6f * s,  3.3f * s);
  }
  c->close_path(c);
}

static void trace_bowl_dish(DogCanvas *c) {
  c->begin_path(c);
  c->move_to(c, -10.5f, -4.0f);
  c->line_to(c,  10.5f, -4.0f);
  c->line_to(c,  14.0f,  7.0f);
  c->cubic_to(c, 14.6f, 9.0f, 14.0f, 10.0f, 12.0f, 10.0f);
  c->line_to(c, -12.0f, 10.0f);
  c->cubic_to(c, -14.0f, 10.0f, -14.6f, 9.0f, -14.0f, 7.0f);
  c->close_path(c);
}

static void trace_ingot_boat(DogCanvas *c) {
  c->begin_path(c);
  c->move_to(c, -17.0f, -5.5f);
  c->cubic_to(c, -9.0f,  1.8f,  9.0f,  1.8f,  17.0f, -5.5f);
  c->cubic_to(c, 17.6f,  1.5f, 15.6f,  7.6f,  12.2f,  8.8f);
  c->cubic_to(c,  5.0f, 11.6f, -5.0f, 11.6f, -12.2f,  8.8f);
  c->cubic_to(c,-15.6f,  7.6f,-17.6f,  1.5f, -17.0f, -5.5f);
  c->close_path(c);
}

void dog_render_pointer(DogCanvas *c, float size_px, bool festive, bool bowl) {
  const DogColor ink = 0xFF292129u;
  const DogColor coral = 0xFFFF523Du;
  const DogColor kibble = 0xFFF09E3Du;
  float s = (size_px / 44.0f) * 0.83f;

  c->save(c);
  c->translate(c, size_px * 0.5f, size_px * 0.5f);
  c->scale(c, s, s);
  if (!bowl && !festive) c->rotate(c, -45.0f * DEG_F);

  if (festive && bowl) {
    /* 竹竿串小红鞭炮 */
    const float cr[5][3] = {
      {  1.6f, -4.8f,  26.0f },
      { 10.6f, -1.2f, -26.0f },
      {  1.6f,  2.6f,  24.0f },
      { 10.6f,  6.2f, -24.0f },
      {  2.0f,  9.8f,  22.0f }
    };
    float sx = 6.2f, sy = 16.4f;

    /* White sticker halo */
    c->begin_path(c);
    c->move_to(c, -16.2f, 13.5f); c->line_to(c, 11.8f, -14.5f);
    c->stroke(c, 0xFFFFFFFFu, 7.4f, DOG_LINE_CAP_ROUND);

    c->begin_path(c);
    c->move_to(c, 6.2f, -9.0f);
    c->cubic_to(c, 5.5f, -1.0f, 7.0f, 7.0f, 6.2f, 15.5f);
    c->stroke(c, 0xFFFFFFFFu, 4.6f, DOG_LINE_CAP_ROUND);

    for (int i = 0; i < 5; i++) {
      c->begin_path(c);
      add_round_rect_rot(c, cr[i][0], cr[i][1], 8.2f, 3.6f, 1.4f, cr[i][2]);
      c->stroke(c, 0xFFFFFFFFu, 4.0f, DOG_LINE_CAP_ROUND);
    }

    c->begin_path(c);
    for (int i = 0; i < 8; i++) {
      float a = (float)i * PI_F * 0.25f, r = (i & 1) ? 1.7f : 4.4f;
      float px = sx + cosf(a) * r, py = sy + sinf(a) * r;
      if (i == 0) c->move_to(c, px, py); else c->line_to(c, px, py);
    }
    c->close_path(c);
    c->stroke(c, 0xFFFFFFFFu, 4.0f, DOG_LINE_CAP_ROUND);

    /* Bamboo stick */
    c->begin_path(c);
    c->move_to(c, -16.2f, 13.5f); c->line_to(c, 11.8f, -14.5f);
    c->stroke(c, ink, 4.4f, DOG_LINE_CAP_ROUND);
    c->stroke(c, 0xFFC68843u, 2.4f, DOG_LINE_CAP_ROUND);
    c->begin_path(c);
    c->move_to(c, -14.8f, 11.4f); c->line_to(c, 10.6f, -14.0f);
    c->stroke(c, 0xFFE8BA78u, 0.85f, DOG_LINE_CAP_ROUND);

    /* Fuse cord */
    c->begin_path(c);
    c->move_to(c, 6.2f, -9.0f);
    c->cubic_to(c, 5.5f, -1.0f, 7.0f, 7.0f, 6.2f, 15.5f);
    c->stroke(c, 0xFF7A1212u, 1.6f, DOG_LINE_CAP_ROUND);

    /* 5 staggered little red firecrackers with gold band */
    for (int i = 0; i < 5; i++) {
      c->begin_path(c);
      add_round_rect_rot(c, cr[i][0], cr[i][1], 8.2f, 3.6f, 1.4f, cr[i][2]);
      c->fill(c, 0xFFE52525u);
      c->begin_path(c);
      add_round_rect_rot(c, cr[i][0], cr[i][1], 2.2f, 3.3f, 0.7f, cr[i][2]);
      c->fill(c, 0xFFFFD24Cu);
      c->begin_path(c);
      add_round_rect_rot(c, cr[i][0], cr[i][1], 8.2f, 3.6f, 1.4f, cr[i][2]);
      c->stroke(c, ink, 1.25f, DOG_LINE_CAP_ROUND);
    }

    /* Spark star */
    c->begin_path(c);
    for (int i = 0; i < 8; i++) {
      float a = (float)i * PI_F * 0.25f, r = (i & 1) ? 1.7f : 4.4f;
      float px = sx + cosf(a) * r, py = sy + sinf(a) * r;
      if (i == 0) c->move_to(c, px, py); else c->line_to(c, px, py);
    }
    c->close_path(c);
    c->fill(c, 0xFFFF6B1Au);
    c->stroke(c, ink, 0.9f, DOG_LINE_CAP_ROUND);
    c->begin_path(c);
    c->add_ellipse(c, sx, sy, 1.5f, 1.5f, 0.0f);
    c->fill(c, 0xFFFFF078u);
  } else if (festive) {
    /* 金元宝 */
    c->begin_path(c);
    c->add_ellipse(c, 0.0f, -4.2f, 8.6f, 6.2f, 0.0f);
    c->stroke(c, 0xFFFFFFFFu, 4.0f, DOG_LINE_CAP_ROUND);
    trace_ingot_boat(c);
    c->stroke(c, 0xFFFFFFFFu, 4.0f, DOG_LINE_CAP_ROUND);

    const DogColor domeCols[3] = { 0xFFFFF3B0u, 0xFFFFD54Fu, 0xFFE89B10u };
    const float stops[3] = { 0.0f, 0.5f, 1.0f };
    c->begin_path(c);
    c->add_ellipse(c, 0.0f, -4.2f, 8.6f, 6.2f, 0.0f);
    c->fill_grad(c, 0.0f, -10.5f, 0.0f, 2.0f, domeCols, stops, 3);
    c->stroke(c, ink, 1.65f, DOG_LINE_CAP_ROUND);

    const DogColor boatCols[3] = { 0xFFFFE073u, 0xFFF6B724u, 0xFFC97A0Au };
    trace_ingot_boat(c);
    c->fill_grad(c, 0.0f, -6.0f, 0.0f, 11.0f, boatCols, stops, 3);
    c->stroke(c, ink, 1.75f, DOG_LINE_CAP_ROUND);

    c->begin_path(c);
    c->move_to(c, -10.5f, 4.2f);
    c->cubic_to(c, -4.5f, 7.6f, 4.5f, 7.6f, 10.5f, 4.2f);
    c->stroke(c, color_with_alpha(0x00B86A08u, 0.65f), 1.4f, DOG_LINE_CAP_ROUND);

    c->begin_path(c);
    c->add_ellipse(c, -2.2f, -7.2f, 3.6f, 1.35f, 0.0f);
    c->fill(c, color_with_alpha(0x00FFFFFFu, 0.85f));
    c->begin_path(c);
    c->add_ellipse(c, -11.0f, -1.2f, 2.2f, 0.9f, 0.0f);
    c->fill(c, color_with_alpha(0x00FFFFFFu, 0.85f));
  } else if (bowl) {
    /* Q版 珊瑚红狗粮碗 */
    const float kxy[3][2] = { {-7.0f, -5.0f}, {7.0f, -5.0f}, {0.0f, -7.0f} };
    for (int i = 0; i < 3; i++) {
      c->begin_path(c);
      c->add_ellipse(c, kxy[i][0], kxy[i][1], 4.0f, 4.0f, 0.0f);
      c->stroke(c, 0xFFFFFFFFu, 4.0f, DOG_LINE_CAP_ROUND);
    }
    trace_bowl_dish(c);
    c->stroke(c, 0xFFFFFFFFu, 4.0f, DOG_LINE_CAP_ROUND);
    for (int i = 0; i < 3; i++) {
      c->begin_path(c);
      c->add_ellipse(c, kxy[i][0], kxy[i][1], 4.0f, 4.0f, 0.0f);
      c->fill(c, kibble);
      c->stroke(c, ink, 1.8f, DOG_LINE_CAP_ROUND);
    }
    trace_bowl_dish(c);
    c->fill(c, coral);
    c->stroke(c, ink, 1.8f, DOG_LINE_CAP_ROUND);
  } else {
    /* Q版 白色骨头 */
    trace_bone_path(c);
    c->stroke(c, 0xFFFFFFFFu, 4.0f, DOG_LINE_CAP_ROUND);
    trace_bone_path(c);
    c->fill(c, 0xFFFFFFFFu);
    c->stroke(c, ink, 1.8f, DOG_LINE_CAP_ROUND);
  }

  /* Centered click hotspot dot */
  c->begin_path(c);
  c->add_ellipse(c, 0.0f, 0.0f, 1.55f, 1.55f, 0.0f);
  c->fill(c, ink);
  c->restore(c);
}

void dog_render_tray_icon(DogCanvas *c, float size_px, bool festive) {
  float s = size_px / 32.0f;
  c->save(c);
  c->scale(c, s, s);
  /* Cute rounded corgi head badge */
  c->begin_path(c);
  c->move_to(c, 5.5f, 13.0f); c->line_to(c, 3.5f, 3.0f); c->line_to(c, 12.5f, 8.0f); c->close_path(c);
  c->move_to(c, 26.5f, 13.0f); c->line_to(c, 28.5f, 3.0f); c->line_to(c, 19.5f, 8.0f); c->close_path(c);
  c->fill(c, 0xFFDF923Fu);
  c->stroke(c, 0xFF1A130Fu, 1.5f, DOG_LINE_CAP_ROUND);

  c->begin_path(c);
  c->add_ellipse(c, 16.0f, 18.0f, 11.5f, 10.2f, 0.0f);
  c->fill(c, 0xFFDF923Fu);
  c->stroke(c, 0xFF1A130Fu, 1.5f, DOG_LINE_CAP_ROUND);

  c->begin_path(c);
  c->add_ellipse(c, 16.0f, 21.8f, 8.5f, 5.8f, 0.0f);
  c->fill(c, 0xFFFFF7EAu);

  if (festive) {
    c->begin_path(c);
    c->add_ellipse(c, 16.0f, 8.2f, 6.2f, 4.0f, 0.0f);
    c->fill(c, COL_FESTIVE_RED);
    c->stroke(c, COL_FESTIVE_GOLD, 1.3f, DOG_LINE_CAP_ROUND);
    c->begin_path(c);
    c->add_ellipse(c, 16.0f, 3.8f, 2.0f, 2.0f, 0.0f);
    c->fill(c, COL_FESTIVE_GOLD);
  }

  c->begin_path(c);
  c->add_ellipse(c, 11.5f, 16.8f, 1.8f, 1.9f, 0.0f);
  c->add_ellipse(c, 20.5f, 16.8f, 1.8f, 1.9f, 0.0f);
  c->fill(c, 0xFF1A0C04u);

  c->begin_path(c);
  c->add_ellipse(c, 16.0f, 20.5f, 2.4f, 1.7f, 0.0f);
  c->fill(c, 0xFF171110u);
  c->restore(c);
}
