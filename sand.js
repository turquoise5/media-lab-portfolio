// Wind-blown sand ripples, after Werner (1995). Recoloured dark blue.
// Ported from the main site's background.
(function () {
  const host = document.getElementById("sand-container");
  if (!host) return;

  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
  host.appendChild(canvas);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;

  const grid = document.createElement("canvas");
  const gctx = grid.getContext("2d");

  const CELL = 7;        // screen pixels per cell
  const HOP = 4;         // cells a grain travels per hop
  const P_SAND = 0.6;    // chance to land on sand
  const P_BARE = 0.4;    // chance to land on bare ground
  const SHADOW_REACH = 6;

  // Colour ramp: shadow -> mid -> highlight.
  const SHADOW = [4, 12, 30];
  const MID = [14, 36, 72];
  const LIGHT = [48, 92, 150];

  let W = 0, H = 0, cols = 0, rows = 0, h = null, img = null;
  const n = Math.hypot(0.55, 0.83), lx = -0.55 / n, ly = -0.83 / n;
  const idx = (x, y) => (((y % rows) + rows) % rows) * cols + (((x % cols) + cols) % cols);

  function inShadow(x, y) {
    for (let d = 1; d <= SHADOW_REACH; d++)
      if (h[idx(x - d, y)] - h[idx(x, y)] >= d * 0.5) return true;
    return false;
  }
  const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  function avalanche(x, y) {
    for (let r = 0; r < 3; r++) {
      let c = h[idx(x, y)];
      for (const [dx, dy] of N4) {
        if (c - h[idx(x + dx, y + dy)] >= 3) { h[idx(x, y)]--; h[idx(x + dx, y + dy)]++; c--; }
      }
    }
  }
  function step(count) {
    for (let i = 0; i < count; i++) {
      const x0 = (Math.random() * cols) | 0, y0 = (Math.random() * rows) | 0;
      if (h[idx(x0, y0)] <= 0 || inShadow(x0, y0)) continue;
      h[idx(x0, y0)]--;
      let x = x0, hops = 0;
      while (hops < 8) {
        x += HOP; hops++;
        const p = inShadow(x, y0) ? 1 : h[idx(x, y0)] > 0 ? P_SAND : P_BARE;
        if (Math.random() < p || hops === 8) { h[idx(x, y0)]++; break; }
      }
      avalanche(x0, y0); avalanche(x, y0);
    }
  }
  function draw() {
    const d = img.data;
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const o = (y * cols + x) * 4;
        const gx = h[idx(x + 1, y)] - h[idx(x - 1, y)];
        const gy = h[idx(x, y + 1)] - h[idx(x, y - 1)];
        let t = 0.5 + 0.16 * (gx * lx + gy * ly) + 0.04 * (h[idx(x, y)] - 4);
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const [a, b, u] = t < 0.5 ? [SHADOW, MID, t * 2] : [MID, LIGHT, (t - 0.5) * 2];
        d[o] = a[0] + (b[0] - a[0]) * u;
        d[o + 1] = a[1] + (b[1] - a[1]) * u;
        d[o + 2] = a[2] + (b[2] - a[2]) * u;
        d[o + 3] = 255;
      }
    gctx.putImageData(img, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(grid, 0, 0, cols, rows, 0, 0, W, H);
  }
  function reset() {
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = W; canvas.height = H;
    cols = Math.max(8, Math.floor(W / CELL)); rows = Math.max(8, Math.floor(H / CELL));
    grid.width = cols; grid.height = rows;
    img = gctx.createImageData(cols, rows);
    h = new Int16Array(cols * rows);
    for (let i = 0; i < h.length; i++) h[i] = 3 + ((Math.random() * 2) | 0);
    const per = Math.floor(cols * rows * 0.3);
    for (let i = 0; i < 45; i++) step(per);
    draw();
  }

  reset();
  window.addEventListener("resize", reset);
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  let last = 0;
  function frame(t) {
    requestAnimationFrame(frame);
    if (document.hidden || t - last < 50) return;
    last = t;
    step(Math.floor(cols * rows * 0.3));
    draw();
  }
  requestAnimationFrame(frame);
})();
