/*
 * DogCursor Windows Native App (Pure Win32 + built-in GDI+, ZERO WebView2 / Electron / .NET)
 * - Standalone single .exe (~150-250 KB), ~3-6 MB RAM
 * - 300x300 per-pixel alpha layered window via UpdateLayeredWindow (no fullscreen buffer!)
 * - Zero-lag hardware themed system cursor via CreateIconIndirect + SetSystemCursor
 *   with automatic SystemParametersInfoW(SPI_SETCURSORS) restore on pause/exit/shutdown/crash
 * - System tray icon with Chinese menu, multi-monitor & Per-Monitor DPI v2, Registry persistence
 */
#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>
#include <mmsystem.h>
#include <math.h>
#include <string.h>
#include <stdlib.h>
#include "dog_engine.h"

/* ============================================================================
 * 1. Minimal GDI+ Flat C API Declarations (built into gdiplus.dll on every Windows)
 * ============================================================================ */
typedef int GpStatus;
typedef uint32_t ARGB;
typedef struct GpGraphics GpGraphics;
typedef struct GpBitmap   GpBitmap;
typedef struct GpImage    GpImage;
typedef struct GpPath     GpPath;
typedef struct GpBrush    GpBrush;
typedef struct GpSolidFill GpSolidFill;
typedef struct GpLineGradient GpLineGradient;
typedef struct GpPen      GpPen;
typedef struct GpMatrix   GpMatrix;
typedef struct { float X, Y; } GpPointF;

typedef struct {
  UINT32 GdiplusVersion;
  void  *DebugEventCallback;
  BOOL   SuppressBackgroundThread;
  BOOL   SuppressExternalCodecs;
} GdiplusStartupInput;

#define GP_PIXEL_FORMAT_32BPP_ARGB  0x0026200A
#define GP_PIXEL_FORMAT_32BPP_PARGB 0x000E200B
#define GP_SMOOTHING_ANTIALIAS      4
#define GP_FILL_MODE_WINDING        1
#define GP_MATRIX_PREPEND           0
#define GP_UNIT_WORLD               0
#define GP_LINECAP_FLAT             0
#define GP_LINECAP_ROUND            2
#define GP_DASHCAP_FLAT             0
#define GP_DASHCAP_ROUND            2
#define GP_LINEJOIN_ROUND           2
#define GP_COMBINE_INTERSECT        1
#define GP_WRAP_TILE_FLIP_XY        3

#define GPAPI __stdcall

extern GpStatus GPAPI GdiplusStartup(ULONG_PTR *token, const GdiplusStartupInput *input, void *output);
extern void     GPAPI GdiplusShutdown(ULONG_PTR token);
extern GpStatus GPAPI GdipCreateBitmapFromScan0(int w, int h, int stride, int fmt, BYTE *scan0, GpBitmap **bmp);
extern GpStatus GPAPI GdipDisposeImage(GpImage *img);
extern GpStatus GPAPI GdipGetImageGraphicsContext(GpImage *img, GpGraphics **g);
extern GpStatus GPAPI GdipDeleteGraphics(GpGraphics *g);
extern GpStatus GPAPI GdipSetSmoothingMode(GpGraphics *g, int mode);
extern GpStatus GPAPI GdipGraphicsClear(GpGraphics *g, ARGB color);
extern GpStatus GPAPI GdipSaveGraphics(GpGraphics *g, UINT *state);
extern GpStatus GPAPI GdipRestoreGraphics(GpGraphics *g, UINT state);
extern GpStatus GPAPI GdipTranslateWorldTransform(GpGraphics *g, float dx, float dy, int order);
extern GpStatus GPAPI GdipScaleWorldTransform(GpGraphics *g, float sx, float sy, int order);
extern GpStatus GPAPI GdipRotateWorldTransform(GpGraphics *g, float angleDeg, int order);
extern GpStatus GPAPI GdipMultiplyWorldTransform(GpGraphics *g, const GpMatrix *m, int order);
extern GpStatus GPAPI GdipCreateMatrix2(float m11, float m12, float m21, float m22, float dx, float dy, GpMatrix **m);
extern GpStatus GPAPI GdipDeleteMatrix(GpMatrix *m);
extern GpStatus GPAPI GdipCreatePath(int fillMode, GpPath **path);
extern GpStatus GPAPI GdipResetPath(GpPath *path);
extern GpStatus GPAPI GdipDeletePath(GpPath *path);
extern GpStatus GPAPI GdipStartPathFigure(GpPath *path);
extern GpStatus GPAPI GdipClosePathFigure(GpPath *path);
extern GpStatus GPAPI GdipAddPathLine(GpPath *path, float x1, float y1, float x2, float y2);
extern GpStatus GPAPI GdipAddPathBezier(GpPath *path, float x1, float y1, float x2, float y2,
                                        float x3, float y3, float x4, float y4);
extern GpStatus GPAPI GdipAddPathEllipse(GpPath *path, float x, float y, float w, float h);
extern GpStatus GPAPI GdipCreateSolidFill(ARGB color, GpSolidFill **brush);
extern GpStatus GPAPI GdipSetSolidFillColor(GpSolidFill *brush, ARGB color);
extern GpStatus GPAPI GdipDeleteBrush(GpBrush *brush);
extern GpStatus GPAPI GdipCreateLineBrush(const GpPointF *p1, const GpPointF *p2, ARGB c1, ARGB c2,
                                          int wrapMode, GpLineGradient **brush);
extern GpStatus GPAPI GdipSetLinePresetBlend(GpLineGradient *brush, const ARGB *blend,
                                             const float *positions, int count);
extern GpStatus GPAPI GdipCreatePen1(ARGB color, float width, int unit, GpPen **pen);
extern GpStatus GPAPI GdipSetPenColor(GpPen *pen, ARGB color);
extern GpStatus GPAPI GdipSetPenWidth(GpPen *pen, float width);
extern GpStatus GPAPI GdipSetPenLineCap197819(GpPen *pen, int startCap, int endCap, int dashCap);
extern GpStatus GPAPI GdipSetPenLineJoin(GpPen *pen, int lineJoin);
extern GpStatus GPAPI GdipDeletePen(GpPen *pen);
extern GpStatus GPAPI GdipFillPath(GpGraphics *g, GpBrush *brush, GpPath *path);
extern GpStatus GPAPI GdipDrawPath(GpGraphics *g, GpPen *pen, GpPath *path);
extern GpStatus GPAPI GdipSetClipPath(GpGraphics *g, GpPath *path, int combineMode);

/* ============================================================================
 * 2. GDI+ DogCanvas Backend (Zero per-frame GDI+ object churn)
 * ============================================================================ */
#define GP_STACK_MAX 24

typedef struct {
  GpGraphics  *g;
  GpPath      *path;
  GpSolidFill *brush;
  GpPen       *pen;
  float cur_x, cur_y;
  bool  has_cur;
  UINT  state_stack[GP_STACK_MAX];
  float alpha_stack[GP_STACK_MAX];
  int   depth;
  float alpha;
} GpCanvasCtx;

static inline ARGB apply_alpha(DogColor col, float alpha) {
  if (alpha >= 0.999f) return col;
  uint32_t a = (col >> 24) & 0xFFu;
  uint32_t na = (uint32_t)(a * alpha + 0.5f);
  if (na > 255u) na = 255u;
  return (col & 0x00FFFFFFu) | (na << 24);
}

static void gp_save(DogCanvas *c) {
  GpCanvasCtx *ctx = (GpCanvasCtx *)c->user;
  if (ctx->depth < GP_STACK_MAX) {
    GdipSaveGraphics(ctx->g, &ctx->state_stack[ctx->depth]);
    ctx->alpha_stack[ctx->depth] = ctx->alpha;
    ctx->depth++;
  }
}
static void gp_restore(DogCanvas *c) {
  GpCanvasCtx *ctx = (GpCanvasCtx *)c->user;
  if (ctx->depth > 0) {
    ctx->depth--;
    GdipRestoreGraphics(ctx->g, ctx->state_stack[ctx->depth]);
    ctx->alpha = ctx->alpha_stack[ctx->depth];
  }
}
static void gp_translate(DogCanvas *c, float x, float y) {
  GdipTranslateWorldTransform(((GpCanvasCtx *)c->user)->g, x, y, GP_MATRIX_PREPEND);
}
static void gp_scale(DogCanvas *c, float sx, float sy) {
  GdipScaleWorldTransform(((GpCanvasCtx *)c->user)->g, sx, sy, GP_MATRIX_PREPEND);
}
static void gp_rotate(DogCanvas *c, float rad) {
  GdipRotateWorldTransform(((GpCanvasCtx *)c->user)->g, rad * 57.295779513f, GP_MATRIX_PREPEND);
}
static void gp_transform(DogCanvas *c, float a, float b, float c1, float d, float e, float f) {
  GpMatrix *m = NULL;
  if (GdipCreateMatrix2(a, b, c1, d, e, f, &m) == 0 && m) {
    GdipMultiplyWorldTransform(((GpCanvasCtx *)c->user)->g, m, GP_MATRIX_PREPEND);
    GdipDeleteMatrix(m);
  }
}
static void gp_set_alpha(DogCanvas *c, float a) {
  ((GpCanvasCtx *)c->user)->alpha = a < 0.0f ? 0.0f : (a > 1.0f ? 1.0f : a);
}
static float gp_get_alpha(DogCanvas *c) {
  return ((GpCanvasCtx *)c->user)->alpha;
}
static void gp_begin_path(DogCanvas *c) {
  GpCanvasCtx *ctx = (GpCanvasCtx *)c->user;
  GdipResetPath(ctx->path);
  ctx->has_cur = false;
}
static void gp_move_to(DogCanvas *c, float x, float y) {
  GpCanvasCtx *ctx = (GpCanvasCtx *)c->user;
  GdipStartPathFigure(ctx->path);
  ctx->cur_x = x; ctx->cur_y = y; ctx->has_cur = true;
}
static void gp_line_to(DogCanvas *c, float x, float y) {
  GpCanvasCtx *ctx = (GpCanvasCtx *)c->user;
  if (!ctx->has_cur) { gp_move_to(c, x, y); return; }
  GdipAddPathLine(ctx->path, ctx->cur_x, ctx->cur_y, x, y);
  ctx->cur_x = x; ctx->cur_y = y;
}
static void gp_quad_to(DogCanvas *c, float cx, float cy, float x, float y) {
  GpCanvasCtx *ctx = (GpCanvasCtx *)c->user;
  if (!ctx->has_cur) { gp_move_to(c, x, y); return; }
  float x0 = ctx->cur_x, y0 = ctx->cur_y;
  float c1x = x0 + (2.0f / 3.0f) * (cx - x0), c1y = y0 + (2.0f / 3.0f) * (cy - y0);
  float c2x = x  + (2.0f / 3.0f) * (cx - x),  c2y = y  + (2.0f / 3.0f) * (cy - y);
  GdipAddPathBezier(ctx->path, x0, y0, c1x, c1y, c2x, c2y, x, y);
  ctx->cur_x = x; ctx->cur_y = y;
}
static void gp_cubic_to(DogCanvas *c, float c1x, float c1y, float c2x, float c2y, float x, float y) {
  GpCanvasCtx *ctx = (GpCanvasCtx *)c->user;
  if (!ctx->has_cur) { gp_move_to(c, x, y); return; }
  GdipAddPathBezier(ctx->path, ctx->cur_x, ctx->cur_y, c1x, c1y, c2x, c2y, x, y);
  ctx->cur_x = x; ctx->cur_y = y;
}
static void gp_close_path(DogCanvas *c) {
  GpCanvasCtx *ctx = (GpCanvasCtx *)c->user;
  GdipClosePathFigure(ctx->path);
  ctx->has_cur = false;
}
static void gp_add_ellipse(DogCanvas *c, float cx, float cy, float rx, float ry, float rot) {
  GpCanvasCtx *ctx = (GpCanvasCtx *)c->user;
  if (fabsf(rot) < 1e-4f) {
    GdipStartPathFigure(ctx->path);
    GdipAddPathEllipse(ctx->path, cx - rx, cy - ry, rx * 2.0f, ry * 2.0f);
    ctx->has_cur = false;
    return;
  }
  const float k = 0.55228475f;
  float co = cosf(rot), si = sinf(rot);
  #define EX(lx, ly) (cx + (lx) * co - (ly) * si)
  #define EY(lx, ly) (cy + (lx) * si + (ly) * co)
  gp_move_to(c, EX(rx, 0), EY(rx, 0));
  gp_cubic_to(c, EX(rx, ry * k), EY(rx, ry * k), EX(rx * k, ry), EY(rx * k, ry), EX(0, ry), EY(0, ry));
  gp_cubic_to(c, EX(-rx * k, ry), EY(-rx * k, ry), EX(-rx, ry * k), EY(-rx, ry * k), EX(-rx, 0), EY(-rx, 0));
  gp_cubic_to(c, EX(-rx, -ry * k), EY(-rx, -ry * k), EX(-rx * k, -ry), EY(-rx * k, -ry), EX(0, -ry), EY(0, -ry));
  gp_cubic_to(c, EX(rx * k, -ry), EY(rx * k, -ry), EX(rx, -ry * k), EY(rx, -ry * k), EX(rx, 0), EY(rx, 0));
  gp_close_path(c);
  #undef EX
  #undef EY
}
static void gp_fill(DogCanvas *c, DogColor color) {
  GpCanvasCtx *ctx = (GpCanvasCtx *)c->user;
  GdipSetSolidFillColor(ctx->brush, apply_alpha(color, ctx->alpha));
  GdipFillPath(ctx->g, (GpBrush *)ctx->brush, ctx->path);
}
static void gp_fill_grad(DogCanvas *c, float x0, float y0, float x1, float y1,
                         const DogColor *colors, const float *stops, int count) {
  GpCanvasCtx *ctx = (GpCanvasCtx *)c->user;
  if (count < 2) { gp_fill(c, count > 0 ? colors[0] : 0xFFFFFFFFu); return; }
  GpPointF p1 = { x0, y0 }, p2 = { x1, y1 };
  GpLineGradient *lg = NULL;
  if (GdipCreateLineBrush(&p1, &p2, apply_alpha(colors[0], ctx->alpha),
                          apply_alpha(colors[count - 1], ctx->alpha), GP_WRAP_TILE_FLIP_XY, &lg) == 0 && lg) {
    if (count > 2 && count <= 8) {
      ARGB adj[8];
      for (int i = 0; i < count; i++) adj[i] = apply_alpha(colors[i], ctx->alpha);
      GdipSetLinePresetBlend(lg, adj, stops, count);
    }
    GdipFillPath(ctx->g, (GpBrush *)lg, ctx->path);
    GdipDeleteBrush((GpBrush *)lg);
  }
}
static void gp_stroke(DogCanvas *c, DogColor color, float width, DogLineCap cap) {
  GpCanvasCtx *ctx = (GpCanvasCtx *)c->user;
  int lc = (cap == DOG_LINE_CAP_ROUND) ? GP_LINECAP_ROUND : GP_LINECAP_FLAT;
  int dc = (cap == DOG_LINE_CAP_ROUND) ? GP_DASHCAP_ROUND : GP_DASHCAP_FLAT;
  GdipSetPenColor(ctx->pen, apply_alpha(color, ctx->alpha));
  GdipSetPenWidth(ctx->pen, width);
  GdipSetPenLineCap197819(ctx->pen, lc, lc, dc);
  GdipSetPenLineJoin(ctx->pen, GP_LINEJOIN_ROUND);
  GdipDrawPath(ctx->g, ctx->pen, ctx->path);
}
static void gp_clip(DogCanvas *c) {
  GpCanvasCtx *ctx = (GpCanvasCtx *)c->user;
  GdipSetClipPath(ctx->g, ctx->path, GP_COMBINE_INTERSECT);
}

static void init_gp_canvas(DogCanvas *canvas, GpCanvasCtx *ctx, GpGraphics *g) {
  memset(ctx, 0, sizeof(*ctx));
  ctx->g = g;
  ctx->alpha = 1.0f;
  GdipSetSmoothingMode(g, GP_SMOOTHING_ANTIALIAS);
  GdipCreatePath(GP_FILL_MODE_WINDING, &ctx->path);
  GdipCreateSolidFill(0xFFFFFFFFu, &ctx->brush);
  GdipCreatePen1(0xFF000000u, 1.0f, GP_UNIT_WORLD, &ctx->pen);

  canvas->user        = ctx;
  canvas->save        = gp_save;
  canvas->restore     = gp_restore;
  canvas->translate   = gp_translate;
  canvas->scale       = gp_scale;
  canvas->rotate      = gp_rotate;
  canvas->transform   = gp_transform;
  canvas->set_alpha   = gp_set_alpha;
  canvas->get_alpha   = gp_get_alpha;
  canvas->begin_path  = gp_begin_path;
  canvas->move_to     = gp_move_to;
  canvas->line_to     = gp_line_to;
  canvas->quad_to     = gp_quad_to;
  canvas->cubic_to    = gp_cubic_to;
  canvas->close_path  = gp_close_path;
  canvas->add_ellipse = gp_add_ellipse;
  canvas->fill        = gp_fill;
  canvas->fill_grad   = gp_fill_grad;
  canvas->stroke      = gp_stroke;
  canvas->clip        = gp_clip;
}

static void free_gp_canvas(GpCanvasCtx *ctx) {
  if (ctx->pen)   GdipDeletePen(ctx->pen);
  if (ctx->brush) GdipDeleteBrush((GpBrush *)ctx->brush);
  if (ctx->path)  GdipDeletePath(ctx->path);
  ctx->pen = NULL; ctx->brush = NULL; ctx->path = NULL;
}

/* ============================================================================
 * 3. Layered Surface & Hardware Cursor / Tray Icon Builders
 * ============================================================================ */
typedef struct {
  int w, h;
  HDC hdc;
  HBITMAP hbmp;
  HBITMAP old_bmp;
  BYTE *bits;
  GpBitmap *gp_bmp;
  GpGraphics *gp_g;
  GpCanvasCtx ctx;
  DogCanvas canvas;
} LayeredSurface;

static bool surface_create(LayeredSurface *s, int w, int h, bool premul) {
  memset(s, 0, sizeof(*s));
  s->w = w; s->h = h;
  HDC screen = GetDC(NULL);
  s->hdc = CreateCompatibleDC(screen);
  ReleaseDC(NULL, screen);
  if (!s->hdc) return false;

  BITMAPINFO bi;
  memset(&bi, 0, sizeof(bi));
  bi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
  bi.bmiHeader.biWidth = w;
  bi.bmiHeader.biHeight = -h; /* top-down DIB */
  bi.bmiHeader.biPlanes = 1;
  bi.bmiHeader.biBitCount = 32;
  bi.bmiHeader.biCompression = BI_RGB;
  s->hbmp = CreateDIBSection(s->hdc, &bi, DIB_RGB_COLORS, (void **)&s->bits, NULL, 0);
  if (!s->hbmp || !s->bits) { DeleteDC(s->hdc); s->hdc = NULL; return false; }
  s->old_bmp = (HBITMAP)SelectObject(s->hdc, s->hbmp);

  int fmt = premul ? GP_PIXEL_FORMAT_32BPP_PARGB : GP_PIXEL_FORMAT_32BPP_ARGB;
  if (GdipCreateBitmapFromScan0(w, h, w * 4, fmt, s->bits, &s->gp_bmp) != 0 ||
      GdipGetImageGraphicsContext((GpImage *)s->gp_bmp, &s->gp_g) != 0) {
    SelectObject(s->hdc, s->old_bmp);
    DeleteObject(s->hbmp);
    DeleteDC(s->hdc);
    memset(s, 0, sizeof(*s));
    return false;
  }
  init_gp_canvas(&s->canvas, &s->ctx, s->gp_g);
  return true;
}

static void surface_destroy(LayeredSurface *s) {
  free_gp_canvas(&s->ctx);
  if (s->gp_g)   GdipDeleteGraphics(s->gp_g);
  if (s->gp_bmp) GdipDisposeImage((GpImage *)s->gp_bmp);
  if (s->hdc) {
    if (s->old_bmp) SelectObject(s->hdc, s->old_bmp);
    DeleteDC(s->hdc);
  }
  if (s->hbmp) DeleteObject(s->hbmp);
  memset(s, 0, sizeof(*s));
}

static HICON make_cursor_or_icon(int size_px, bool is_cursor, bool festive, bool bowl, bool tray) {
  LayeredSurface tmp;
  if (!surface_create(&tmp, size_px, size_px, false)) return NULL;
  GdipGraphicsClear(tmp.gp_g, 0x00000000u);
  if (tray) dog_render_tray_icon(&tmp.canvas, (float)size_px, festive);
  else      dog_render_pointer(&tmp.canvas, (float)size_px, festive, bowl);

  /* Explicit zeroed 1bpp AND mask so Windows always honors the 32bpp alpha channel */
  int maskStride = ((size_px + 15) / 16) * 2;
  BYTE maskBuf[128 * 16];
  memset(maskBuf, 0, (size_t)(maskStride * size_px < (int)sizeof(maskBuf) ? maskStride * size_px : (int)sizeof(maskBuf)));
  HBITMAP hMask = CreateBitmap(size_px, size_px, 1, 1, maskBuf);
  ICONINFO ii;
  memset(&ii, 0, sizeof(ii));
  ii.fIcon = is_cursor ? FALSE : TRUE;
  ii.xHotspot = (DWORD)(size_px / 2);
  ii.yHotspot = (DWORD)(size_px / 2);
  ii.hbmMask = hMask;
  ii.hbmColor = tmp.hbmp;
  HICON res = CreateIconIndirect(&ii);
  if (hMask) DeleteObject(hMask);
  surface_destroy(&tmp);
  return res;
}

/* ============================================================================
 * 4. Application State, Registry Settings, Tray Menu & Global Mouse Hook
 * ============================================================================ */
#define WM_TRAYICON       (WM_APP + 1)
#define WM_MOUSE_EVENT    (WM_APP + 2)
#define TIMER_FRAME       1
#define OCR_NORMAL_ID     32512u
#define OCR_APPSTART_ID   32650u

enum {
  IDM_TOGGLE = 1001,
  IDM_LOW_POWER,
  IDM_KEEP_POINTER,
  IDM_SKIN_Q,
  IDM_SKIN_NY,
  IDM_BREED_CORGI,
  IDM_BREED_HUSKY,
  IDM_BREED_COLLIE,
  IDM_BREED_GOLDEN,
  IDM_SIZE_SMALL,
  IDM_SIZE_MED,
  IDM_SIZE_LARGE,
  IDM_QUIT
};

static HWND          g_hwnd = NULL;
static HHOOK         g_mouse_hook = NULL;
static ULONG_PTR     g_gdip_token = 0;
static NOTIFYICONDATAW g_nid;
static bool          g_tray_added = false;
static UINT          g_msg_taskbar_created = 0;

static LayeredSurface g_surface;
static int            g_surf_dpi = 96;
static DogAppState    g_dog;
static double         g_qpc_inv = 0.0;
static double         g_last_sec = 0.0;

/* User preferences (persisted in HKCU\Software\DogCursor) */
static DogSkinId  g_skin = DOG_SKIN_NEW_YEAR;
static DogBreedId g_breed = DOG_BREED_CORGI;
static int        g_scale_pct = 78; /* 55 / 78 / 116 */
static bool       g_low_power = true;
static bool       g_keep_pointer = false;
static bool       g_paused = false;
static bool       g_timer_high_res = false;

/* Hardware cursor management */
static HCURSOR g_cur_icons[2][2]; /* [festive][bowl] */
static HICON   g_tray_icons[2];   /* [festive] */
static bool    g_cursor_applied = false;
static bool    g_cursor_festive = false;
static bool    g_cursor_bowl = false;
static int     g_cursor_dpi = 96;

/* Drag tracking */
static bool  g_left_down = false;
static bool  g_dragging = false;
static POINT g_press_origin = {0, 0};

/* Pending click/wheel from low-level mouse hook */
static volatile LONG g_pending_action = DOG_ACTION_NONE;
static volatile LONG g_pending_wheel = 0;

static double now_seconds(void) {
  LARGE_INTEGER c;
  QueryPerformanceCounter(&c);
  return (double)c.QuadPart * g_qpc_inv;
}

static void restore_system_cursors(void) {
  if (g_cursor_applied) {
    SystemParametersInfoW(SPI_SETCURSORS, 0, NULL, 0);
    g_cursor_applied = false;
  }
}

static LONG WINAPI crash_handler(EXCEPTION_POINTERS *ep) {
  (void)ep;
  restore_system_cursors();
  return EXCEPTION_CONTINUE_SEARCH;
}

static void rebuild_cursor_bitmaps(int dpi) {
  int px = MulDiv(44, dpi, 96);
  if (px < 32) px = 32;
  if (px > 96) px = 96;
  for (int f = 0; f < 2; f++) {
    for (int b = 0; b < 2; b++) {
      if (g_cur_icons[f][b]) DestroyCursor(g_cur_icons[f][b]);
      g_cur_icons[f][b] = (HCURSOR)make_cursor_or_icon(px, true, f != 0, b != 0, false);
    }
  }
  g_cursor_dpi = dpi;
}

static void sync_system_cursor(void) {
  if (g_paused || g_keep_pointer) {
    restore_system_cursors();
    return;
  }
  bool festive = (g_skin == DOG_SKIN_NEW_YEAR);
  bool bowl = g_dragging;
  if (g_cursor_applied && g_cursor_festive == festive && g_cursor_bowl == bowl) return;
  HCURSOR src = g_cur_icons[festive ? 1 : 0][bowl ? 1 : 0];
  if (!src) return;
  HCURSOR c1 = (HCURSOR)CopyIcon((HICON)src);
  if (c1) SetSystemCursor(c1, OCR_NORMAL_ID);
  HCURSOR c2 = (HCURSOR)CopyIcon((HICON)src);
  if (c2) SetSystemCursor(c2, OCR_APPSTART_ID);
  g_cursor_applied = true;
  g_cursor_festive = festive;
  g_cursor_bowl = bowl;
}

static void load_settings(void) {
  HKEY hKey = NULL;
  if (RegOpenKeyExW(HKEY_CURRENT_USER, L"Software\\DogCursor", 0, KEY_READ, &hKey) != ERROR_SUCCESS)
    return;
  DWORD v = 0, sz = sizeof(v);
  if (RegQueryValueExW(hKey, L"Skin", NULL, NULL, (BYTE *)&v, &sz) == ERROR_SUCCESS)
    g_skin = (v == DOG_SKIN_Q) ? DOG_SKIN_Q : DOG_SKIN_NEW_YEAR;
  sz = sizeof(v);
  if (RegQueryValueExW(hKey, L"Breed", NULL, NULL, (BYTE *)&v, &sz) == ERROR_SUCCESS && v < DOG_BREED_COUNT)
    g_breed = (DogBreedId)v;
  sz = sizeof(v);
  if (RegQueryValueExW(hKey, L"ScalePct", NULL, NULL, (BYTE *)&v, &sz) == ERROR_SUCCESS &&
      (v == 55 || v == 78 || v == 116))
    g_scale_pct = (int)v;
  sz = sizeof(v);
  if (RegQueryValueExW(hKey, L"LowPower", NULL, NULL, (BYTE *)&v, &sz) == ERROR_SUCCESS)
    g_low_power = (v != 0);
  sz = sizeof(v);
  if (RegQueryValueExW(hKey, L"KeepPointer", NULL, NULL, (BYTE *)&v, &sz) == ERROR_SUCCESS)
    g_keep_pointer = (v != 0);
  RegCloseKey(hKey);
}

static void save_settings(void) {
  HKEY hKey = NULL;
  if (RegCreateKeyExW(HKEY_CURRENT_USER, L"Software\\DogCursor", 0, NULL, 0,
                      KEY_WRITE, NULL, &hKey, NULL) != ERROR_SUCCESS)
    return;
  DWORD v;
  v = (DWORD)g_skin;         RegSetValueExW(hKey, L"Skin", 0, REG_DWORD, (const BYTE *)&v, sizeof(v));
  v = (DWORD)g_breed;        RegSetValueExW(hKey, L"Breed", 0, REG_DWORD, (const BYTE *)&v, sizeof(v));
  v = (DWORD)g_scale_pct;    RegSetValueExW(hKey, L"ScalePct", 0, REG_DWORD, (const BYTE *)&v, sizeof(v));
  v = g_low_power ? 1u : 0u; RegSetValueExW(hKey, L"LowPower", 0, REG_DWORD, (const BYTE *)&v, sizeof(v));
  v = g_keep_pointer ? 1u : 0u; RegSetValueExW(hKey, L"KeepPointer", 0, REG_DWORD, (const BYTE *)&v, sizeof(v));
  RegCloseKey(hKey);
}

static void configure_timer(void) {
  if (!g_hwnd) return;
  KillTimer(g_hwnd, TIMER_FRAME);
  if (g_paused) {
    if (g_timer_high_res) { timeEndPeriod(1); g_timer_high_res = false; }
    return;
  }
  if (!g_low_power && !g_timer_high_res) { timeBeginPeriod(1); g_timer_high_res = true; }
  else if (g_low_power && g_timer_high_res) { timeEndPeriod(1); g_timer_high_res = false; }
  UINT ms = g_low_power ? 16u : 8u;
  SetTimer(g_hwnd, TIMER_FRAME, ms, NULL);
}

static void update_tray_icon(void) {
  if (!g_tray_added) return;
  g_nid.hIcon = g_tray_icons[g_skin == DOG_SKIN_NEW_YEAR ? 1 : 0];
  lstrcpynW(g_nid.szTip,
            g_skin == DOG_SKIN_NEW_YEAR ? L"狗狗光标 · 新年贺岁" : L"狗狗光标 · Q版",
            (int)(sizeof(g_nid.szTip) / sizeof(wchar_t)));
  Shell_NotifyIconW(NIM_MODIFY, &g_nid);
}

static LRESULT CALLBACK low_level_mouse_proc(int code, WPARAM wParam, LPARAM lParam) {
  if (code == HC_ACTION && !g_paused) {
    const MSLLHOOKSTRUCT *ms = (const MSLLHOOKSTRUCT *)lParam;
    switch (wParam) {
      case WM_LBUTTONDOWN:
        InterlockedExchange(&g_pending_action, DOG_ACTION_LEFT);
        break;
      case WM_RBUTTONDOWN:
        InterlockedExchange(&g_pending_action, DOG_ACTION_RIGHT);
        break;
      case WM_MBUTTONDOWN:
        InterlockedExchange(&g_pending_action, DOG_ACTION_BOTH);
        break;
      case WM_MOUSEWHEEL: {
        short delta = (short)HIWORD(ms->mouseData);
        InterlockedExchangeAdd(&g_pending_wheel, (LONG)delta);
        break;
      }
      default: break;
    }
  }
  return CallNextHookEx(g_mouse_hook, code, wParam, lParam);
}

static int get_system_dpi(void) {
  HDC dc = GetDC(NULL);
  int dpi = dc ? GetDeviceCaps(dc, LOGPIXELSX) : 96;
  if (dc) ReleaseDC(NULL, dc);
  return dpi > 48 ? dpi : 96;
}

static void ensure_surface_dpi(int dpi) {
  if (g_surface.hdc && g_surf_dpi == dpi) return;
  surface_destroy(&g_surface);
  int px = MulDiv(300, dpi, 96);
  if (px < 240) px = 240;
  if (px > 600) px = 600;
  surface_create(&g_surface, px, px, true);
  g_surf_dpi = dpi;
}

static void tick_frame(void) {
  if (g_paused || !g_hwnd) return;
  double now = now_seconds();
  float dt = (float)(now - g_last_sec);
  g_last_sec = now;
  if (dt < 0.001f) dt = 0.001f;
  if (dt > 0.05f)  dt = 0.05f;

  POINT pt;
  if (!GetCursorPos(&pt)) return;

  /* Current virtual desktop bounds */
  int vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
  int vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
  int vw = GetSystemMetrics(SM_CXVIRTUALSCREEN);
  int vh = GetSystemMetrics(SM_CYVIRTUALSCREEN);
  if (vw <= 0) { vx = 0; vy = 0; vw = GetSystemMetrics(SM_CXSCREEN); vh = GetSystemMetrics(SM_CYSCREEN); }

  float dpiScale = (float)g_surf_dpi / 96.0f;
  float lx = (float)(pt.x - vx) / dpiScale;
  float ly = (float)(pt.y - vy) / dpiScale;
  dog_state_set_bounds(&g_dog, (float)vw / dpiScale, (float)vh / dpiScale);

  /* Detect drag >= 3px just like macOS main.swift */
  bool leftNow = (GetAsyncKeyState(VK_LBUTTON) & 0x8000) != 0;
  bool wasDragging = g_dragging;
  if (leftNow) {
    if (!g_left_down) { g_left_down = true; g_press_origin = pt; }
    else if (!g_dragging && hypotf((float)(pt.x - g_press_origin.x), (float)(pt.y - g_press_origin.y)) >= 3.0f) {
      g_dragging = true;
    }
  } else {
    g_left_down = false;
    g_dragging = false;
  }

  DogInputAction act = (DogInputAction)InterlockedExchange(&g_pending_action, DOG_ACTION_NONE);
  LONG wheel = InterlockedExchange(&g_pending_wheel, 0);
  float sdy = 0.0f;
  if (g_dragging) {
    act = DOG_ACTION_DRAG;
  } else if (wasDragging) {
    act = DOG_ACTION_DROP;
  } else if (wheel != 0) {
    act = DOG_ACTION_SCROLL;
    sdy = (float)wheel / 12.0f;
  }

  sync_system_cursor();

  float scale = (float)g_scale_pct / 100.0f;
  dog_state_input(&g_dog, lx, ly, g_breed, g_skin, scale, act, 0.0f, sdy, now);
  dog_state_step(&g_dog, dt, now);

  /* Render into 300x300 premultiplied ARGB surface */
  ensure_surface_dpi(g_surf_dpi);
  if (!g_surface.hdc) return;
  GdipGraphicsClear(g_surface.gp_g, 0x00000000u);

  int winX = vx + (int)floorf(g_dog.draw_x * dpiScale + 0.5f) - g_surface.w / 2;
  int winY = vy + (int)floorf(g_dog.draw_y * dpiScale + 0.5f) - MulDiv(175, g_surf_dpi, 96);
  float relX = (float)g_surface.w * 0.5f;
  float relY = (float)MulDiv(175, g_surf_dpi, 96);

  dog_render(&g_surface.canvas, &g_dog.cur_pose, g_breed,
             relX, relY, scale * 0.93f * dpiScale, now, g_skin == DOG_SKIN_NEW_YEAR);

  POINT ptDst = { winX, winY };
  POINT ptSrc = { 0, 0 };
  SIZE  szWnd = { g_surface.w, g_surface.h };
  BLENDFUNCTION bf = { AC_SRC_OVER, 0, 255, AC_SRC_ALPHA };
  UpdateLayeredWindow(g_hwnd, NULL, &ptDst, &szWnd, g_surface.hdc, &ptSrc, 0, &bf, ULW_ALPHA);
  if (!IsWindowVisible(g_hwnd)) ShowWindow(g_hwnd, SW_SHOWNOACTIVATE);
}

static void show_tray_menu(HWND hwnd) {
  HMENU m = CreatePopupMenu();
  if (!m) return;
  AppendMenuW(m, MF_STRING, IDM_TOGGLE, g_paused ? L"恢复狗狗光标" : L"暂停并恢复系统光标");
  AppendMenuW(m, MF_STRING | (g_low_power ? MF_CHECKED : 0), IDM_LOW_POWER, L"低占用模式（60 帧）");
  AppendMenuW(m, MF_STRING | (g_keep_pointer ? MF_CHECKED : 0), IDM_KEEP_POINTER, L"始终保留系统指针");
  AppendMenuW(m, MF_SEPARATOR, 0, NULL);
  AppendMenuW(m, MF_STRING | (g_skin == DOG_SKIN_Q ? MF_CHECKED : 0), IDM_SKIN_Q, L"Q版");
  AppendMenuW(m, MF_STRING | (g_skin == DOG_SKIN_NEW_YEAR ? MF_CHECKED : 0), IDM_SKIN_NY, L"Q版 · 新年贺岁");
  AppendMenuW(m, MF_SEPARATOR, 0, NULL);
  AppendMenuW(m, MF_STRING | (g_breed == DOG_BREED_CORGI  ? MF_CHECKED : 0), IDM_BREED_CORGI,  L"柯基");
  AppendMenuW(m, MF_STRING | (g_breed == DOG_BREED_HUSKY  ? MF_CHECKED : 0), IDM_BREED_HUSKY,  L"哈士奇");
  AppendMenuW(m, MF_STRING | (g_breed == DOG_BREED_COLLIE ? MF_CHECKED : 0), IDM_BREED_COLLIE, L"边牧");
  AppendMenuW(m, MF_STRING | (g_breed == DOG_BREED_GOLDEN ? MF_CHECKED : 0), IDM_BREED_GOLDEN, L"金毛");
  AppendMenuW(m, MF_SEPARATOR, 0, NULL);
  AppendMenuW(m, MF_STRING | (g_scale_pct == 55  ? MF_CHECKED : 0), IDM_SIZE_SMALL, L"小");
  AppendMenuW(m, MF_STRING | (g_scale_pct == 78  ? MF_CHECKED : 0), IDM_SIZE_MED,   L"中");
  AppendMenuW(m, MF_STRING | (g_scale_pct == 116 ? MF_CHECKED : 0), IDM_SIZE_LARGE, L"大");
  AppendMenuW(m, MF_SEPARATOR, 0, NULL);
  AppendMenuW(m, MF_STRING, IDM_QUIT, L"退出狗狗光标");

  POINT pt; GetCursorPos(&pt);
  SetForegroundWindow(hwnd);
  TrackPopupMenu(m, TPM_RIGHTBUTTON | TPM_BOTTOMALIGN, pt.x, pt.y, 0, hwnd, NULL);
  PostMessageW(hwnd, WM_NULL, 0, 0);
  DestroyMenu(m);
}

static LRESULT CALLBACK wnd_proc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
  if (g_msg_taskbar_created && msg == g_msg_taskbar_created) {
    g_tray_added = Shell_NotifyIconW(NIM_ADD, &g_nid) != FALSE;
    return 0;
  }
  switch (msg) {
    case WM_TIMER:
      if (wParam == TIMER_FRAME) tick_frame();
      return 0;

    case WM_TRAYICON:
      if (LOWORD(lParam) == WM_RBUTTONUP || LOWORD(lParam) == WM_LBUTTONUP || LOWORD(lParam) == WM_CONTEXTMENU) {
        show_tray_menu(hwnd);
      }
      return 0;

    case WM_COMMAND:
      switch (LOWORD(wParam)) {
        case IDM_TOGGLE:
          g_paused = !g_paused;
          if (g_paused) {
            ShowWindow(hwnd, SW_HIDE);
            restore_system_cursors();
          } else {
            g_last_sec = now_seconds();
            sync_system_cursor();
          }
          configure_timer();
          break;
        case IDM_LOW_POWER:
          g_low_power = !g_low_power;
          configure_timer();
          save_settings();
          break;
        case IDM_KEEP_POINTER:
          g_keep_pointer = !g_keep_pointer;
          sync_system_cursor();
          save_settings();
          break;
        case IDM_SKIN_Q:
          g_skin = DOG_SKIN_Q;
          sync_system_cursor();
          update_tray_icon();
          save_settings();
          break;
        case IDM_SKIN_NY:
          g_skin = DOG_SKIN_NEW_YEAR;
          sync_system_cursor();
          update_tray_icon();
          save_settings();
          break;
        case IDM_BREED_CORGI:  g_breed = DOG_BREED_CORGI;  save_settings(); break;
        case IDM_BREED_HUSKY:  g_breed = DOG_BREED_HUSKY;  save_settings(); break;
        case IDM_BREED_COLLIE: g_breed = DOG_BREED_COLLIE; save_settings(); break;
        case IDM_BREED_GOLDEN: g_breed = DOG_BREED_GOLDEN; save_settings(); break;
        case IDM_SIZE_SMALL:   g_scale_pct = 55;  save_settings(); break;
        case IDM_SIZE_MED:     g_scale_pct = 78;  save_settings(); break;
        case IDM_SIZE_LARGE:   g_scale_pct = 116; save_settings(); break;
        case IDM_QUIT:
          DestroyWindow(hwnd);
          break;
      }
      return 0;

    case WM_DPICHANGED: {
      int dpi = HIWORD(wParam);
      if (dpi >= 48) {
        g_surf_dpi = dpi;
        ensure_surface_dpi(dpi);
        if (dpi != g_cursor_dpi) {
          rebuild_cursor_bitmaps(dpi);
          g_cursor_applied = false;
          sync_system_cursor();
        }
      }
      return 0;
    }

    case WM_DISPLAYCHANGE:
      return 0;

    case WM_QUERYENDSESSION:
    case WM_ENDSESSION:
      restore_system_cursors();
      return TRUE;

    case WM_DESTROY:
      KillTimer(hwnd, TIMER_FRAME);
      if (g_timer_high_res) { timeEndPeriod(1); g_timer_high_res = false; }
      restore_system_cursors();
      if (g_tray_added) { Shell_NotifyIconW(NIM_DELETE, &g_nid); g_tray_added = false; }
      PostQuitMessage(0);
      return 0;
  }
  return DefWindowProcW(hwnd, msg, wParam, lParam);
}

static void enable_dpi_awareness(void) {
  HMODULE u32 = GetModuleHandleW(L"user32.dll");
  if (u32) {
    typedef BOOL (WINAPI *SetDpiCtxFn)(HANDLE);
    SetDpiCtxFn fn = (SetDpiCtxFn)(void *)GetProcAddress(u32, "SetProcessDpiAwarenessContext");
    if (fn && fn((HANDLE)(INT_PTR)-4)) return; /* DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 */
  }
  SetProcessDPIAware();
}

int WINAPI wWinMain(HINSTANCE hInst, HINSTANCE hPrev, LPWSTR lpCmd, int nShow) {
  (void)hPrev; (void)lpCmd; (void)nShow;

  /* Prevent duplicate instances */
  HANDLE hMutex = CreateMutexW(NULL, TRUE, L"Local\\DogCursorWinSingleInstance");
  if (hMutex && GetLastError() == ERROR_ALREADY_EXISTS) {
    CloseHandle(hMutex);
    return 0;
  }

  enable_dpi_awareness();
  SetUnhandledExceptionFilter(crash_handler);

  LARGE_INTEGER freq;
  QueryPerformanceFrequency(&freq);
  g_qpc_inv = 1.0 / (double)freq.QuadPart;

  GdiplusStartupInput gsi = { 1, NULL, FALSE, FALSE };
  if (GdiplusStartup(&g_gdip_token, &gsi, NULL) != 0) {
    if (hMutex) CloseHandle(hMutex);
    return 1;
  }

  load_settings();
  g_surf_dpi = get_system_dpi();
  ensure_surface_dpi(g_surf_dpi);
  rebuild_cursor_bitmaps(g_surf_dpi);

  int trayPx = MulDiv(32, g_surf_dpi, 96);
  if (trayPx < 16) trayPx = 16;
  g_tray_icons[0] = make_cursor_or_icon(trayPx, false, false, false, true);
  g_tray_icons[1] = make_cursor_or_icon(trayPx, false, true,  false, true);

  WNDCLASSEXW wc;
  memset(&wc, 0, sizeof(wc));
  wc.cbSize = sizeof(wc);
  wc.lpfnWndProc = wnd_proc;
  wc.hInstance = hInst;
  wc.lpszClassName = L"DogCursorOverlayClass";
  wc.hIcon = g_tray_icons[1];
  RegisterClassExW(&wc);

  g_hwnd = CreateWindowExW(
    WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
    wc.lpszClassName, L"狗狗光标", WS_POPUP,
    0, 0, g_surface.w, g_surface.h, NULL, NULL, hInst, NULL);
  if (!g_hwnd) {
    restore_system_cursors();
    GdiplusShutdown(g_gdip_token);
    if (hMutex) CloseHandle(hMutex);
    return 1;
  }

  /* Register system tray icon */
  g_msg_taskbar_created = RegisterWindowMessageW(L"TaskbarCreated");
  memset(&g_nid, 0, sizeof(g_nid));
  g_nid.cbSize = sizeof(g_nid);
  g_nid.hWnd = g_hwnd;
  g_nid.uID = 1;
  g_nid.uFlags = NIF_ICON | NIF_MESSAGE | NIF_TIP;
  g_nid.uCallbackMessage = WM_TRAYICON;
  g_nid.hIcon = g_tray_icons[g_skin == DOG_SKIN_NEW_YEAR ? 1 : 0];
  lstrcpynW(g_nid.szTip,
            g_skin == DOG_SKIN_NEW_YEAR ? L"狗狗光标 · 新年贺岁" : L"狗狗光标 · Q版",
            (int)(sizeof(g_nid.szTip) / sizeof(wchar_t)));
  g_tray_added = Shell_NotifyIconW(NIM_ADD, &g_nid) != FALSE;

  /* Initialize dog near current cursor */
  POINT pt = { 640, 400 };
  GetCursorPos(&pt);
  int vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
  int vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
  int vw = GetSystemMetrics(SM_CXVIRTUALSCREEN);
  int vh = GetSystemMetrics(SM_CYVIRTUALSCREEN);
  if (vw <= 0) { vx = 0; vy = 0; vw = GetSystemMetrics(SM_CXSCREEN); vh = GetSystemMetrics(SM_CYSCREEN); }
  float dpiScale = (float)g_surf_dpi / 96.0f;
  g_last_sec = now_seconds();
  dog_state_init(&g_dog, (float)(pt.x - vx) / dpiScale, (float)(pt.y - vy) / dpiScale,
                 (float)g_scale_pct / 100.0f, g_breed, g_skin,
                 (float)vw / dpiScale, (float)vh / dpiScale, g_last_sec);

  g_mouse_hook = SetWindowsHookExW(WH_MOUSE_LL, low_level_mouse_proc, hInst, 0);
  sync_system_cursor();
  tick_frame();
  configure_timer();

  /* Trim startup working set for minimal resident memory */
  SetProcessWorkingSetSize(GetCurrentProcess(), (SIZE_T)-1, (SIZE_T)-1);

  MSG msg;
  while (GetMessageW(&msg, NULL, 0, 0) > 0) {
    TranslateMessage(&msg);
    DispatchMessageW(&msg);
  }

  if (g_mouse_hook) UnhookWindowsHookEx(g_mouse_hook);
  restore_system_cursors();
  surface_destroy(&g_surface);
  for (int f = 0; f < 2; f++) {
    if (g_tray_icons[f]) DestroyIcon(g_tray_icons[f]);
    for (int b = 0; b < 2; b++)
      if (g_cur_icons[f][b]) DestroyCursor(g_cur_icons[f][b]);
  }
  GdiplusShutdown(g_gdip_token);
  if (hMutex) CloseHandle(hMutex);
  return 0;
}
