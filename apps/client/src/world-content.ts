import { forestGeometry, mapGeometry, tileKey, worldMapManifest } from '@sherwood/shared';
import { isometricProjection } from '@sherwood/world-renderer';
import forestImage from '../../../assets/examples/studio-claro.png';
import { forestMap, forestSheet, forestTilesetKey } from './forest-map.js';

async function loadImage(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

export async function loadWorldContent(releaseId: string | null, signal: AbortSignal) {
  if (!releaseId) {
    const map = forestMap();
    const image = await loadImage(forestImage);
    return { map, npcs: [], geometry: forestGeometry, projection: isometricProjection(map), textures: new Map([[forestTilesetKey, { asset: forestSheet, image }]]) };
  }

  const url = `/api/world/maps/${encodeURIComponent(releaseId)}`;
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('No se pudo descargar la versión del mapa.');
  const content = worldMapManifest.safeParse(await response.json());
  if (!content.success) throw new Error('Los datos de la versión del mapa están incompletos.');
  const { map, tilesets, npcs } = content.data;
  const images = new Map<string, Promise<HTMLImageElement>>();
  const textures = new Map<string, { asset: (typeof tilesets)[number]; image: HTMLImageElement }>();

  async function loadAsset(asset: (typeof tilesets)[number]) {
    let pending = images.get(asset.assetId);
    if (!pending) {
      pending = (async () => {
        const result = await fetch(`${url}/assets/${asset.assetId}/${asset.revision}`, { signal });
        if (!result.ok) throw new Error();
        const blob = await result.blob();
        if (crypto.subtle) {
          const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
          const hex = Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
          if (hex !== asset.sha256) throw new Error();
        }
        const objectUrl = URL.createObjectURL(blob);
        try { return await loadImage(objectUrl); }
        finally { URL.revokeObjectURL(objectUrl); }
      })();
      images.set(asset.assetId, pending);
    }
    try {
      const image = await pending;
      if (image.naturalWidth !== asset.width || image.naturalHeight !== asset.height) throw new Error();
      textures.set(tileKey(asset), { asset, image });
    } catch {
      throw new Error(`No se pudo cargar el conjunto de teselas «${asset.name}».`);
    }
  }

  for (let i = 0; i < tilesets.length; i += 6) await Promise.all(tilesets.slice(i, i + 6).map(loadAsset));
  return { map, npcs, textures, geometry: mapGeometry(map), projection: isometricProjection(map) };
}

export type WorldContent = Awaited<ReturnType<typeof loadWorldContent>>;
