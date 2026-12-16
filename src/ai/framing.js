import jsfeat from '../../public/codecs/jsfeat/face.js';
import { detectSmartCropHeuristic } from './vision.js';

const detections = new WeakMap();

// Caller supplies a bounded preview. Cache only while that preview is alive.
export function frontalFaces(image) {
  if (detections.has(image)) return detections.get(image);
  const { width, height, data } = image;
  const gray = new jsfeat.matrix_t(width, height, jsfeat.U8C1_t);
  jsfeat.imgproc.grayscale(data, width, height, gray);
  jsfeat.imgproc.equalize_histogram(gray, gray);
  const size = (width + 1) * (height + 1);
  const sum = new Int32Array(size);
  const squares = new Float64Array(size);
  jsfeat.imgproc.compute_integral_image(gray, sum, squares, null);
  const candidates = jsfeat.haar.detect_multi_scale(sum, squares, null, null,
    width, height, jsfeat.haar.frontalface, 1.15, 1);
  const faces = jsfeat.haar.group_rectangles(candidates, 3).map(face => ({
    x: face.x / width, y: face.y / height, width: face.width / width, height: face.height / height
  }));
  detections.set(image, faces);
  return faces;
}

function axis(start, end, length) {
  return Math.min(1 - length, Math.max(0, (start + end - length) / 2));
}

export function focusBox(image, width, height, ratio, mode) {
  const [a,b] = ratio.split(':').map(Number);
  const r = a * height / (b * width);
  const w = Math.min(1, r), h = Math.min(1, 1/r);
  const faces = mode === 'face' ? frontalFaces(image) : [];
  let x, y, overflow = false;
  if (faces.length) {
    const left = Math.min(...faces.map(f => f.x - f.width * .12));
    const right = Math.max(...faces.map(f => f.x + f.width * 1.12));
    const top = Math.min(...faces.map(f => f.y - f.height * .42));
    const bottom = Math.max(...faces.map(f => f.y + f.height * 1.12));
    x = axis(left, right, w);
    y = axis(top, bottom, h);
    overflow = right - left > w || bottom - top > h;
  } else {
    const crop = detectSmartCropHeuristic(image, a/b);
    x = crop.saliencyScore ? axis(crop.x/image.width, (crop.x+crop.width)/image.width, w) : (1-w)/2;
    y = crop.saliencyScore ? axis(crop.y/image.height, (crop.y+crop.height)/image.height, h) : (1-h)/2;
  }
  return { box: { x, y, width: w, height: h }, overflow, count: faces.length };
}
