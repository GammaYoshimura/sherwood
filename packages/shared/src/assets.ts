import { z } from 'zod';

export const ASSET_CATEGORIES = {
  tileset: 'Tilesets',
  character: 'Personajes',
  icon: 'Iconos',
} as const;
export const MAX_PNG_BYTES = 4 * 1024 * 1024;
export const MAX_PNG_EDGE = 2048;
export const ANIMATION_ACTIONS = ['idle', 'walk', 'attack', 'cast', 'die'] as const;
const category = z.enum(['tileset', 'character', 'icon']);
const name = z.string().trim().min(1).max(100);

export const assetUpload = z.object({ name, category });
export const assetSearch = z.object({
  q: z.string().trim().max(100).default(''),
  category: category.optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

export const assetMetadata = z.object({
  grid: z.object({
    width: z.int().min(1).max(MAX_PNG_EDGE),
    height: z.int().min(1).max(MAX_PNG_EDGE),
    margin: z.int().min(0).max(MAX_PNG_EDGE),
    spacing: z.int().min(0).max(MAX_PNG_EDGE),
  }),
  anchor: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }),
  animations: z.partialRecord(z.enum(ANIMATION_ACTIONS), z.object({
    frames: z.array(z.int().min(0)).min(1).max(128),
    fps: z.number().min(1).max(30),
    loop: z.boolean(),
  })),
  provenance: z.object({
    author: z.string().trim().max(120),
    license: z.string().trim().max(120),
    source: z.string().trim().max(300),
  }),
});

export const assetEdit = assetUpload.extend({ revision: z.int().min(1), metadata: assetMetadata });
export type AssetMetadata = z.infer<typeof assetMetadata>;
export type AssetCategory = z.infer<typeof category>;
export type AnimationAction = (typeof ANIMATION_ACTIONS)[number];
export type AssetGrid = AssetMetadata['grid'];

export interface StudioAsset {
  id: string;
  name: string;
  category: AssetCategory;
  width: number;
  height: number;
  bytes: number;
  revision: number;
  metadata: AssetMetadata;
}

export interface AssetPage {
  assets: Omit<StudioAsset, 'metadata'>[];
  hasMore: boolean;
}

export function gridSize(width: number, height: number, grid: AssetGrid) {
  const count = (size: number, cell: number) => Math.max(0,
    Math.floor((size - 2 * grid.margin + grid.spacing) / (cell + grid.spacing)),
  );
  return { columns: count(width, grid.width), rows: count(height, grid.height) };
}

export function frameRect(index: number, columns: number, grid: AssetGrid) {
  return {
    x: grid.margin + (index % columns) * (grid.width + grid.spacing),
    y: grid.margin + Math.floor(index / columns) * (grid.height + grid.spacing),
    width: grid.width,
    height: grid.height,
  };
}
