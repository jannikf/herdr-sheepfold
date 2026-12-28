// osascript -l JavaScript make-icon.js <picture> <out.png>
// Any picture macOS reads (png, svg, icns, ico) as a 128px square without its empty margins.
// Prints its main color as #rrggbb, or "none" for a gray one.
ObjC.import("AppKit");
function canvas(n) {
  const r = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(null, n, n, 8, 4, true, false, $.NSDeviceRGBColorSpace, 0, 0);
  $.NSGraphicsContext.setCurrentContext($.NSGraphicsContext.graphicsContextWithBitmapImageRep(r));
  $.NSGraphicsContext.currentContext.imageInterpolation = 3;
  return r;
}
function run([from, to]) {
  const im = $.NSImage.alloc.initWithContentsOfFile(from);
  if (im.isNil() || !im.isValid) throw new Error("not a picture");
  const N = 256, w = im.size.width, h = im.size.height, k = N / Math.max(w, h);
  const big = canvas(N);
  im.drawInRectFromRectOperationFraction($.NSMakeRect((N - w * k) / 2, (N - h * k) / 2, w * k, h * k), $.NSZeroRect, 2, 1);
  let x0 = N, x1 = -1, y0 = N, y1 = -1;
  const bins = {};
  for (let y = 0; y < N; y += 4) for (let x = 0; x < N; x += 4) {
    const c = big.colorAtXY(x, y);
    if (c.alphaComponent < 0.9) continue; // a shadow is margin too
    x0 = Math.min(x0, x); x1 = Math.max(x1, x + 3); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 3);
    const r = c.redComponent, g = c.greenComponent, b = c.blueComponent, max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    if (max < 0.2 || d / max < 0.35) continue;
    const hue = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    const e = (bins[Math.round(hue * 2) % 12] ??= [0, 0, 0, 0]);
    e[0] += d; e[1] += r * d; e[2] += g * d; e[3] += b * d;
  }
  if (x1 < 0) throw new Error("an empty picture");
  const s = Math.max(x1 - x0, y1 - y0) + 1, cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2;
  const O = 128, q = O / s, out = canvas(O);
  // From the original again, so nothing is scaled twice.
  im.drawInRectFromRectOperationFraction($.NSMakeRect(((N - w * k) / 2 - (cx - s / 2)) * q, ((N - h * k) / 2 - (N - cy - s / 2)) * q, w * k * q, h * k * q), $.NSZeroRect, 2, 1);
  if (!out.representationUsingTypeProperties(4, $()).writeToFileAtomically(to, true)) throw new Error("couldn't write " + to);
  const top = Object.values(bins).sort((a, b) => b[0] - a[0])[0];
  return top && top[0] > 20 ? "#" + top.slice(1).map((v) => Math.round((v / top[0]) * 255).toString(16).padStart(2, "0")).join("") : "none";
}
