import { NPC_BEHAVIORS } from '@sherwood/shared';
import type { MapCell, MapNpcSpawn } from '@sherwood/shared';
import type { NpcDraft } from './encounter-data.js';
import { sameCell } from './map-tools.js';

export const npcFactionColor = { friendly: '#8de4ac', neutral: '#f1d287', hostile: '#ff9898' };
export type NpcOverlay = { catalog: ReadonlyMap<string, NpcDraft>; ready: boolean; selected?: MapNpcSpawn };

export function NpcPlacement({ catalog, spawns, selected, template, patrol, error, locked, onTemplate, onSelect, onPatrol, onUpdate, onRemove }: {
  catalog: NpcOverlay['catalog']; spawns: MapNpcSpawn[]; selected?: MapNpcSpawn; template: string;
  patrol: boolean; error: string; locked: boolean; onTemplate: (value: string) => void; onSelect: (cell: MapCell) => void;
  onPatrol: (value: boolean) => void; onUpdate: (value: MapNpcSpawn) => void; onRemove: () => void;
}) {
  const npc = selected ? catalog.get(selected.npcId)?.document : undefined;
  return <div className="map-panel">
    <h3>Apariciones de NPC</h3>
    {error && <p role="alert">{error}</p>}
    <fieldset disabled={locked}>
      <label>Plantilla de NPC
        <select value={template} onChange={(event) => onTemplate(event.target.value)}>
          <option value="">Elige una plantilla</option>
          {[...catalog.values()].filter(({ document }) => !document.retired).map(({ id, document }) =>
            <option key={id} value={id}>{document.name}</option>)}
        </select>
      </label>
      <p>{patrol ? 'Pulsa celdas libres para añadir puntos de patrulla.' : 'Pulsa una celda libre para colocar el NPC. Selecciona una aparición para editarla.'}</p>
      {spawns.map((spawn) => {
        const record = catalog.get(spawn.npcId)?.document;
        return <button type="button" className="quiet" key={`${spawn.x},${spawn.y}`}
          aria-pressed={Boolean(selected && sameCell(spawn, selected))} onClick={() => onSelect(spawn)}>
          {record?.name ?? 'NPC sin referencia'} · ({spawn.x}, {spawn.y}){record?.retired && ' · Retirado'}
        </button>;
      })}
      {selected && <>
        <div className="map-destination">
          <label>Reaparición (s)<input type="number" min={0} max={86400} value={selected.respawnSeconds}
            onChange={(event) => onUpdate({ ...selected, respawnSeconds: Math.min(86400, Math.max(0, Number(event.target.value))) })} /></label>
          <label>Máximo vivo<input type="number" min={1} max={100} value={selected.maxAlive}
            onChange={(event) => onUpdate({ ...selected, maxAlive: Math.min(100, Math.max(1, Number(event.target.value))) })} /></label>
        </div>
        {npc && <p>{NPC_BEHAVIORS[npc.behavior.kind]}</p>}
        {npc?.behavior.kind === 'aggressive' && <p>Percepción {npc.behavior.perception} celdas · Retorno {npc.behavior.leash} celdas.</p>}
        {npc?.behavior.kind === 'patrol' && <button type="button" className="quiet" aria-pressed={patrol}
          onClick={() => onPatrol(!patrol)}>{patrol ? 'Terminar patrulla' : 'Dibujar patrulla'}</button>}
        {selected.patrol.length > 0 && <ol className="npc-patrol">
          {selected.patrol.map(({ x, y }, index) => {
            function move(offset: number) {
              if (!selected) return;
              const next = [...selected.patrol];
              const from = next[index], to = next[index + offset];
              if (!from || !to) return;
              next[index] = to;
              next[index + offset] = from;
              onUpdate({ ...selected, patrol: next });
            }
            return <li key={index}>({x}, {y}) <span className="npc-patrol-actions">
              <button type="button" className="quiet" aria-label={`Subir punto ${index + 1}`} disabled={index === 0} onClick={() => move(-1)}>↑</button>
              <button type="button" className="quiet" aria-label={`Bajar punto ${index + 1}`} disabled={index === selected.patrol.length - 1} onClick={() => move(1)}>↓</button>
              <button type="button" className="quiet" aria-label={`Quitar punto ${index + 1}`}
                onClick={() => onUpdate({ ...selected, patrol: selected.patrol.filter((_, i) => i !== index) })}>×</button>
            </span></li>;
          })}
        </ol>}
        <button type="button" className="quiet" onClick={onRemove}>Quitar aparición</button>
      </>}
    </fieldset>
  </div>;
}
