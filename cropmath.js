/* ===========================================================================
 *  Cropping: the geometry.   (Nate's MBC-29, Prototype -> Images)
 *
 *  A crop is a rectangle { x, y, w, h } on the picture as it is SHOWN on the screen (in screen pixels, 0,0 at the picture's top left). This works out where it can go and
 *  how it can change as it is dragged, and what it comes to on the real picture. No screen, no canvas: tested in Node, drawn by prototype-ui.js.
 *
 *  A corner dragged with an aspect ratio set keeps that ratio; every result stays inside the picture and no smaller than the minimum.
 * ======================================================================== */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.MCCrop = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /** The shapes offered, like the iPhone's: Free, then the usual ratios (width over height; null is free). */
  const ASPECTS = [
    { key: "free", label: "Free", ratio: null },
    { key: "1:1", label: "Square", ratio: 1 },
    { key: "4:3", label: "4:3", ratio: 4 / 3 },
    { key: "3:4", label: "3:4", ratio: 3 / 4 },
    { key: "16:9", label: "16:9", ratio: 16 / 9 },
    { key: "9:16", label: "9:16", ratio: 9 / 16 },
  ];
  const MIN = 40;                       // the smallest side a crop can be made, in screen pixels

  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

  /** Where a picture of imgW x imgH sits, as large as it can be, centred in a box of boxW x boxH: { x, y, w, h }. */
  function fitRect(boxW, boxH, imgW, imgH) {
    if (!(boxW > 0) || !(boxH > 0) || !(imgW > 0) || !(imgH > 0)) return { x: 0, y: 0, w: 0, h: 0 };
    const scale = Math.min(boxW / imgW, boxH / imgH);
    const w = imgW * scale, h = imgH * scale;
    return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h };
  }

  /** The whole picture. */
  const fullRect = (bounds) => ({ x: 0, y: 0, w: bounds.w, h: bounds.h });

  /** The largest rectangle of this shape that fits in the picture, centred. A null ratio is the whole picture. */
  function withAspect(bounds, ratio) {
    if (!ratio) return fullRect(bounds);
    let w = bounds.w, h = w / ratio;
    if (h > bounds.h) { h = bounds.h; w = h * ratio; }
    return { x: (bounds.w - w) / 2, y: (bounds.h - h) / 2, w, h };
  }

  /** The rectangle moved by dx, dy, kept inside the picture. */
  function moveRect(rect, dx, dy, bounds) {
    return { x: clamp(rect.x + dx, 0, bounds.w - rect.w), y: clamp(rect.y + dy, 0, bounds.h - rect.h), w: rect.w, h: rect.h };
  }

  /**
   * A corner dragged by dx, dy. `corner` is "nw", "ne", "sw" or "se"; the opposite corner stays where it is. With a ratio the shape is kept; it grows with whichever
   * way the finger moved more. Never outside the picture, never smaller than `min`.
   */
  function resizeRect(rect, corner, dx, dy, bounds, ratio, min) {
    const smallest = min === undefined ? MIN : min;
    const sx = corner.includes("e") ? 1 : -1;          // which way the dragged corner is from the anchor
    const sy = corner.includes("s") ? 1 : -1;
    const ax = sx > 0 ? rect.x : rect.x + rect.w;      // the anchor: the corner opposite the one dragged
    const ay = sy > 0 ? rect.y : rect.y + rect.h;
    const px = (sx > 0 ? rect.x + rect.w : rect.x) + dx;
    const py = (sy > 0 ? rect.y + rect.h : rect.y) + dy;
    const roomX = sx > 0 ? bounds.w - ax : ax;
    const roomY = sy > 0 ? bounds.h - ay : ay;
    let w = clamp((px - ax) * sx, smallest, Math.max(smallest, roomX));
    let h = clamp((py - ay) * sy, smallest, Math.max(smallest, roomY));
    if (ratio) {
      w = Math.max(w, h * ratio);                      // the larger of the two ways it was dragged
      h = w / ratio;
      if (w > roomX) { w = roomX; h = w / ratio; }
      if (h > roomY) { h = roomY; w = h * ratio; }
      if (w < smallest) { w = smallest; h = w / ratio; }
      if (h < smallest) { h = smallest; w = h * ratio; }
    }
    return { x: sx > 0 ? ax : ax - w, y: sy > 0 ? ay : ay - h, w, h };
  }

  /**
   * What a crop on the shown picture is on the real one: whole pixels, inside the picture, at least one pixel across.
   * @param shown    { w, h } the picture as drawn on the screen
   * @param natural  { w, h } the picture's real size
   */
  function toImageRect(rect, shown, natural) {
    const kx = natural.w / shown.w, ky = natural.h / shown.h;
    const x = clamp(Math.round(rect.x * kx), 0, natural.w - 1);
    const y = clamp(Math.round(rect.y * ky), 0, natural.h - 1);
    const w = clamp(Math.round(rect.w * kx), 1, natural.w - x);
    const h = clamp(Math.round(rect.h * ky), 1, natural.h - y);
    return { x, y, w, h };
  }

  /** The size a picture is made at: no side longer than `max`, in proportion. */
  function scaledSize(w, h, max) {
    const k = Math.min(1, max / Math.max(w, h));
    return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
  }

  /* ── a picture free inside its box (the viewer) ──────────────────────────
   * A view is { s, x, y }: the picture scaled by s about the middle of its box, then moved by x, y screen pixels. Points are measured from the box's middle. While fingers are
   * down the picture follows them with only loose limits (it can be made smaller or pulled aside); when they lift it settles back into place, as the iPhone's Photos does.
   */
  const ZOOM = { min: 1, max: 6, softMin: 0.4, softMax: 8, double: 2.5 };
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

  /** The view put back where it may rest: not smaller than fits, not larger than ZOOM.max, and no further aside than the edge of the picture. */
  function settleView(view, box, img) {
    const s = clamp(view.s, ZOOM.min, ZOOM.max);
    const maxX = Math.max(0, (img.w * s - box.w) / 2), maxY = Math.max(0, (img.h * s - box.h) / 2);
    return { s, x: clamp(view.x, -maxX, maxX) || 0, y: clamp(view.y, -maxY, maxY) || 0 };      // (|| 0: never a negative zero)
  }

  /** The view scaled by `factor`, the point p staying exactly where it is under the finger (loose limits). */
  function zoomAbout(view, factor, p) {
    const s = clamp(view.s * factor, ZOOM.softMin, ZOOM.softMax);
    const k = s / view.s;
    return { s, x: p.x - (p.x - view.x) * k, y: p.y - (p.y - view.y) * k };
  }

  /** Two fingers moved from `before` { a, b } to `now` { a, b }: the picture is scaled by how the gap changed and moved with the middle of the two. */
  function pinchView(view, before, now) {
    const d0 = dist(before.a, before.b), d1 = dist(now.a, now.b);
    const m0 = mid(before.a, before.b), m1 = mid(now.a, now.b);
    const zoomed = zoomAbout(view, d0 > 0 ? d1 / d0 : 1, m0);
    return { s: zoomed.s, x: zoomed.x + (m1.x - m0.x), y: zoomed.y + (m1.y - m0.y) };
  }

  /** A double tap at p: back to fitting if it is zoomed in, otherwise in to 2.5 times on that point. */
  function doubleTapView(view, p, box, img) {
    if (view.s > 1.05) return { s: 1, x: 0, y: 0 };
    return settleView(zoomAbout(view, ZOOM.double, p), box, img);
  }

  return { ASPECTS, MIN, ZOOM, fitRect, fullRect, withAspect, moveRect, resizeRect, toImageRect, scaledSize, settleView, zoomAbout, pinchView, doubleTapView };
});
