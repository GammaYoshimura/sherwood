import { useEffect, useRef } from 'react';
import { ARMOR_SLOTS, CLASSES, formatCopper, ITEM_KINDS, ITEM_RARITIES, ITEM_STATS, ITEM_TRADE, WEAPON_SLOTS } from '@sherwood/shared';
import type { Equipment, ItemDocument } from '@sherwood/shared';
import { imagePath, useSprite } from './sprite-preview.js';

const slots = { ...WEAPON_SLOTS, ...ARMOR_SLOTS };
const anchor: Record<Equipment['slot'], [number, number]> = {
  head: [48, 23], shoulders: [48, 40], chest: [48, 48], hands: [68, 58], legs: [48, 72], feet: [48, 87],
  mainHand: [69, 60], offHand: [27, 60], twoHand: [61, 61],
};

function AppearancePreview({ item }: { item: Equipment }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { appearance, slot } = item;
  const { sprite, error } = useSprite(appearance?.assetId);
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, 96, 104);
    context.imageSmoothingEnabled = false;
    context.fillStyle = '#13231d';
    context.fillRect(0, 0, 96, 104);
    context.fillStyle = '#32473d';
    context.fillRect(38, 14, 20, 18);
    context.fillRect(36, 34, 24, 29);
    context.fillRect(28, 36, 8, 30);
    context.fillRect(60, 36, 8, 30);
    context.fillRect(38, 63, 8, 24);
    context.fillRect(50, 63, 8, 24);
    context.fillStyle = '#778c7a';
    context.fillRect(41, 18, 14, 12);
    context.fillRect(39, 38, 18, 21);
    if (appearance && sprite) {
      const [x, y] = anchor[slot];
      const scale = 32 / Math.max(sprite.naturalWidth, sprite.naturalHeight);
      const width = Math.max(1, Math.round(sprite.naturalWidth * scale));
      const height = Math.max(1, Math.round(sprite.naturalHeight * scale));
      context.drawImage(sprite, Math.round(x + appearance.offsetX - width / 2), Math.round(y + appearance.offsetY - height / 2), width, height);
    }
  }, [appearance, slot, sprite]);
  if (!appearance) return null;
  return <figure className="item-appearance">
    <canvas ref={canvas} width={96} height={104} aria-label="Apariencia sobre maniquí" />
    <figcaption>{error || 'Apariencia equipada'}</figcaption>
  </figure>;
}

export function ItemPreview({ item }: { item: ItemDocument }) {
  return <aside className="item-preview asset-card" aria-labelledby="item-preview-heading">
    <h3 id="item-preview-heading">Ficha de jugador</h3>
    <div className="item-tooltip">
      <header>
        {item.icon && <img src={imagePath(item.icon.assetId, 'thumbnail')} width="44" height="44" alt="" />}
        <div>
          <h4 data-rarity={item.rarity}>{item.name.trim() || 'Objeto sin nombre'}</h4>
          <p>{ITEM_RARITIES[item.rarity]} · {ITEM_KINDS[item.kind]}</p>
        </div>
      </header>
      <p>{ITEM_TRADE[item.trade]} · Apilamiento {item.maxStack}</p>
      {'slot' in item && <>
        <p>{slots[item.slot]} · Nivel {item.requirements.minLevel}
          {item.requirements.classId && ` · ${CLASSES[item.requirements.classId as keyof typeof CLASSES] ?? item.requirements.classId}`}</p>
        <ul className="item-bonuses">
          {(Object.keys(ITEM_STATS) as (keyof Equipment['bonuses'])[]).filter((stat) => item.bonuses[stat] !== 0).map((stat) => (
            <li key={stat}>{item.bonuses[stat] > 0 ? '+' : ''}{item.bonuses[stat]} {ITEM_STATS[stat].unit} de {ITEM_STATS[stat].name.toLowerCase()}</li>
          ))}
        </ul>
      </>}
      {item.kind === 'consumable' && <p>Cura {item.effect.amount} puntos de salud · Reutilización {item.effect.cooldownSeconds} s</p>}
      {item.description && <p className="item-description">{item.description}</p>}
      {item.buyPrice !== null && <p>Compra · {formatCopper(item.buyPrice)}</p>}
      {item.sellPrice !== null && <p>Venta · {formatCopper(item.sellPrice)}</p>}
    </div>
    {'slot' in item && <AppearancePreview item={item} />}
  </aside>;
}
