// Chrome-context: composes window snapshots into one PNG (data URL).
// arguments[0] = {width, height, background, layers: [{needle, x, y, w, h?, shadow?}]}
//   needle: substring of the window URL or of its <browser>'s content URL ("messenger.xhtml" = main window).
//   x, y ("center" = centered vertically), w (and optional h) are in output pixels; the snapshot is scaled to width w, keeping its aspect ratio.
const spec = arguments[0];
function findWindow(needle) {
  for (const win of Services.wm.getEnumerator(null)) {
    const browser = win.document.querySelector("browser");
    if (win.location.href.includes(needle) || browser?.currentURI?.spec.includes(needle)) {
      return win;
    }
  }
  throw new Error("no window matching " + needle);
}
const main = Services.wm.getMostRecentWindow("mail:3pane");
const canvas = main.document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
canvas.width = spec.width;
canvas.height = spec.height;
const ctx = canvas.getContext("2d");
ctx.fillStyle = spec.background ?? "#e8ebef";
ctx.fillRect(0, 0, spec.width, spec.height);
ctx.imageSmoothingQuality = "high";
for (const layer of spec.layers) {
  const win = findWindow(layer.needle);
  const bitmap = await win.browsingContext.currentWindowGlobal.drawSnapshot(
    null, win.devicePixelRatio, "rgb(255,255,255)", true);
  const h = layer.h ?? Math.round((bitmap.height * layer.w) / bitmap.width);
  if (layer.y == "center") {
    layer.y = Math.max(0, Math.round((spec.height - h) / 2));
  }
  if (layer.shadow) {
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.35)";
    ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = "#fff";
    ctx.fillRect(layer.x, layer.y, layer.w, h);
    ctx.restore();
  }
  ctx.drawImage(bitmap, layer.x, layer.y, layer.w, h);
  if (layer.border) {
    ctx.strokeStyle = "rgba(0,0,0,0.25)";
    ctx.lineWidth = 1;
    ctx.strokeRect(layer.x + 0.5, layer.y + 0.5, layer.w - 1, h - 1);
  }
}
return canvas.toDataURL("image/png");
