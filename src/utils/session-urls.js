// One registry per document, shared by previews, temporary downloads and video.
const active = new Set();

export function createSessionUrl(blob) {
  const url = URL.createObjectURL(blob);
  active.add(url);
  return url;
}

export function releaseSessionUrl(url) {
  if (active.delete(url)) URL.revokeObjectURL(url);
}

export function releaseAllSessionUrls() {
  for (const url of active) releaseSessionUrl(url);
}
