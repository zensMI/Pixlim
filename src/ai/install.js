export async function installVerified(store, files, assets, url) {
  const responses = await Promise.all(files.map(async file => {
    const response = await fetch(url(file), { cache: 'no-store' });
    const data = await response.clone().arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', data);
    const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    if (!response.ok || data.byteLength !== assets[file].bytes || hex !== assets[file].sha256) {
      throw new Error('Pacote inválido');
    }
    return response;
  }));
  const added = [];
  try {
    for (const [index, file] of files.entries()) {
      await store.put(url(file), responses[index]);
      added.push(file);
    }
  } catch (error) {
    await Promise.all(added.map(file => store.delete(url(file))));
    throw error;
  }
}
