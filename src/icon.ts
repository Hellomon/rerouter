import { FindIconOptions, Icon, IconHit, RECT } from './struct';

// The search of an Icon (a small picture) on a screen image: what Page does for things with a fixed place, for things that move.
// ES5 only (otto): no Set, no Map, no Array.from.

/** the icons whose picture is loaded now. Not a field of Rerouter: reset() replaces those, and the pictures would never be released */
let loadedIcons: Icon[] = [];

/** Release the pictures of all the icons that were searched. An icon that is searched again loads its picture again. */
export function releaseLoadedIcons(): void {
  const icons = loadedIcons;
  loadedIcons = [];
  icons.forEach(icon => icon.releaseImage());
}

/** the part of `rect` that is on an image of this size, in whole pixels; null when nothing of it is */
function clampRect(rect: RECT, width: number, height: number): RECT | null {
  const left = Math.max(0, Math.floor(rect.x));
  const top = Math.max(0, Math.floor(rect.y));
  const right = Math.min(width, Math.ceil(rect.x + rect.w));
  const bottom = Math.min(height, Math.ceil(rect.y + rect.h));
  return right > left && bottom > top ? { x: left, y: top, w: right - left, h: bottom - top } : null;
}

/**
 * Every place of the icon on the image, the best first. The coordinates are the ones of the whole image, also when only `rect` is searched.
 * onMiss is told the best score that there was when nothing reached the threshold (it costs one more search, so only give it for debugging).
 */
export function findIconsInImage(image: Image, icon: Icon, options: FindIconOptions = {}, onMiss?: (bestScore: number) => void): IconHit[] {
  // the matching is done by the device: the route tests that run on a computer have none. An icon whose picture is not filled in yet is nowhere
  if (typeof findImages === 'undefined' || icon.base64String === '') {
    return [];
  }

  const imageSize = getImageSize(image);
  const area = clampRect(options.rect ?? { x: 0, y: 0, w: imageSize.width, h: imageSize.height }, imageSize.width, imageSize.height);
  if (area === null) {
    return [];
  }

  if (icon.image === undefined) {
    icon.loadImage();
  }
  if (loadedIcons.indexOf(icon) === -1) {
    loadedIcons.push(icon);
  }
  const { width, height } = getImageSize(icon.image);
  if (width > area.w || height > area.h) {
    return []; // the picture has to fit into what is searched
  }

  const isWhole = area.w === imageSize.width && area.h === imageSize.height;
  const source = isWhole ? image : cropImage(image, area.x, area.y, area.w, area.h);
  const offset = icon.tapOffset ?? { x: 0, y: 0 };
  const hits: IconHit[] = [];
  try {
    const found = findImages(source, icon.image, options.thres ?? icon.thres, options.max ?? 10, true);
    for (const key in found) {
      // findImages gives the corner of the picture
      const x = Math.round(area.x + found[key].x + width / 2);
      const y = Math.round(area.y + found[key].y + height / 2);
      hits.push({ icon, x, y, score: found[key].score, tap: { x: x + offset.x, y: y + offset.y } });
    }
    if (hits.length === 0 && onMiss) {
      onMiss(findImage(source, icon.image).score);
    }
  } finally {
    if (!isWhole) {
      releaseImage(source);
    }
  }

  // findImages can give several corners next to each other for one thing: what is within half a picture of a better hit is that hit
  hits.sort((a, b) => b.score - a.score);
  const kept: IconHit[] = [];
  hits.forEach(hit => {
    if (!kept.some(k => Math.abs(k.x - hit.x) < width / 2 && Math.abs(k.y - hit.y) < height / 2)) {
      kept.push(hit);
    }
  });
  return kept;
}
