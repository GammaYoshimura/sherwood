import { useState } from 'react';
import { factionDocument, raceDocument } from '@sherwood/shared';
import type { AssetPage, ClassDocument, FactionDocument, RaceDocument } from '@sherwood/shared';
import type { Navigate } from './asset-library.js';
import { CatalogEditor } from './encounter-editor.js';
import { encounterRows, useDirectory } from './encounter-data.js';

const factionRows = encounterRows<FactionDocument>;
const classRows = encounterRows<ClassDocument>;
const iconRows = (data: unknown) => {
  const { assets, hasMore } = data as AssetPage;
  return { rows: assets, hasMore };
};
const identity = () => ({ name: '', description: '', available: true, icon: null });

export function PeoplesEditor({ navigation }: { navigation: { current: Navigate } }) {
  const [section, setSection] = useState<'factions' | 'races'>('factions');
  const factions = useDirectory('/api/studio/factions', factionRows);
  const classes = useDirectory('/api/studio/classes', classRows);
  const icons = useDirectory('/api/studio/assets?category=icon', iconRows);
  const error = factions.error || classes.error || icons.error;

  function fields<T extends FactionDocument>(draft: T, set: (value: T) => void) {
    return <>
      <label>Nombre<input required maxLength={100} value={draft.name} onChange={(event) => set({ ...draft, name: event.target.value })} /></label>
      <label>Descripción<textarea maxLength={4000} rows={4} value={draft.description}
        onChange={(event) => set({ ...draft, description: event.target.value })} /></label>
      <label>Emblema o icono<select value={draft.icon ? `${draft.icon.assetId}:${draft.icon.revision}` : ''}
        onChange={(event) => {
          const icon = icons.items?.find((item) => `${item.id}:${item.revision}` === event.target.value);
          set({ ...draft, icon: icon ? { assetId: icon.id, revision: icon.revision } : null });
        }}>
        <option value="">Sin icono</option>
        {draft.icon && !icons.items?.some((item) => item.id === draft.icon?.assetId && item.revision === draft.icon.revision) &&
          <option value={`${draft.icon.assetId}:${draft.icon.revision}`}>Icono de revisión anterior</option>}
        {icons.items?.map((icon) => <option key={icon.id} value={`${icon.id}:${icon.revision}`}>{icon.name}</option>)}
      </select></label>
      <label><span><input type="checkbox" checked={draft.available} style={{ width: 'auto' }}
        onChange={(event) => set({ ...draft, available: event.target.checked })} /> Disponible para creación</span></label>
    </>;
  }

  return <div className="encounter-editor">
    <div className="asset-row" role="group" aria-label="Catálogos">
      <button type="button" className="quiet" aria-pressed={section === 'factions'} onClick={() => navigation.current(() => setSection('factions'))}>Facciones</button>
      <button type="button" className="quiet" aria-pressed={section === 'races'} onClick={() => navigation.current(() => setSection('races'))}>Razas</button>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {section === 'factions' ? <CatalogEditor<FactionDocument> path="/api/studio/factions" navigation={navigation}
      label="Nueva facción" make={identity} parse={(value) => factionDocument.safeParse(value)}
      describe={(entry) => entry.available ? 'Disponible' : 'Oculta'} render={fields} /> :
      <CatalogEditor<RaceDocument> path="/api/studio/races" navigation={navigation}
        label="Nueva raza" make={() => ({ ...identity(), factionId: null, classIds: [] })}
        parse={(value) => raceDocument.safeParse(value)} describe={(entry) => entry.available ? 'Disponible' : 'Oculta'}
        render={(draft, set) => <>
          {fields(draft, set)}
          <label>Facción<select value={draft.factionId ?? ''} onChange={(event) => set({ ...draft, factionId: event.target.value || null })}>
            <option value="">Sin asignar</option>
            {factions.items?.map(({ id, document }) => <option key={id} value={id}>{document.name}</option>)}
          </select></label>
          <fieldset><legend>Clases permitidas</legend>
            {classes.items?.length ? classes.items.map(({ id, document }) => <label key={id}><span>
              <input type="checkbox" style={{ width: 'auto' }} checked={draft.classIds.includes(id)}
                onChange={(event) => set({ ...draft, classIds: event.target.checked
                  ? [...draft.classIds, id] : draft.classIds.filter((value) => value !== id) })} /> {document.name}
            </span></label>) : <p>Crea una clase para poder seleccionarla.</p>}
          </fieldset>
        </>} />}
  </div>;
}
