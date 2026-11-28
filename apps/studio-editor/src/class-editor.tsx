import { classDocument } from '@sherwood/shared';
import type { AssetPage, ClassDocument } from '@sherwood/shared';
import type { Navigate } from './asset-library.js';
import { CatalogEditor, NumberField } from './encounter-editor.js';
import { useDirectory } from './encounter-data.js';

const labels = { health: 'Salud', power: 'Recurso', strength: 'Fuerza', agility: 'Agilidad', intellect: 'Intelecto' } as const;
const keys = Object.keys(labels) as (keyof typeof labels)[];
const newClass = (): ClassDocument => ({
  name: '', icon: null, resource: 'mana',
  initial: { health: 100, power: 100, strength: 10, agility: 10, intellect: 10 },
  growth: { health: 10, power: 5, strength: 1, agility: 1, intellect: 1 },
  experience: Array.from({ length: 10 }, (_, i) => i * i * 100),
});
const iconRows = (data: unknown) => {
  const { assets, hasMore } = data as AssetPage;
  return { rows: assets, hasMore };
};

export function ClassEditor({ navigation, initialId }: { navigation: { current: Navigate }; initialId?: string }) {
  const icons = useDirectory('/api/studio/assets?category=icon', iconRows);
  return <div className="encounter-editor">
    {icons.error && <p className="error" role="alert">{icons.error}</p>}
    <CatalogEditor<ClassDocument> path="/api/studio/classes" navigation={navigation} initialId={initialId}
      label="Nueva clase" make={newClass} parse={(value) => classDocument.safeParse(value)}
      describe={(value) => ({ mana: 'Maná', energy: 'Energía', rage: 'Ira' })[value.resource]}
      render={(draft, set) => <>
        <label>Nombre de clase<input required maxLength={100} value={draft.name}
          onChange={(event) => set({ ...draft, name: event.target.value })} /></label>
        <label>Recurso principal<select value={draft.resource} onChange={(event) =>
          set({ ...draft, resource: event.target.value as ClassDocument['resource'] })}>
          <option value="mana">Maná</option><option value="energy">Energía</option><option value="rage">Ira</option>
        </select></label>
        <label>Icono<select value={draft.icon ? `${draft.icon.assetId}:${draft.icon.revision}` : ''}
          onChange={(event) => {
            const icon = icons.items?.find((item) => `${item.id}:${item.revision}` === event.target.value);
            set({ ...draft, icon: icon ? { assetId: icon.id, revision: icon.revision } : null });
          }}>
          <option value="">Sin icono</option>
          {draft.icon && !icons.items?.some((item) => item.id === draft.icon?.assetId && item.revision === draft.icon.revision) &&
            <option value={`${draft.icon.assetId}:${draft.icon.revision}`}>Icono de revisión anterior</option>}
          {icons.items?.map((icon) => <option key={icon.id} value={`${icon.id}:${icon.revision}`}>{icon.name}</option>)}
        </select></label>
        {(['initial', 'growth'] as const).map((group) => <section key={group}>
          <h4>{group === 'initial' ? 'Atributos iniciales' : 'Crecimiento por nivel'}</h4>
          <div className="item-fields">{keys.map((key) => <NumberField key={key} label={labels[key]}
            value={draft[group][key]} min={group === 'initial' && key === 'health' ? 1 : 0} max={100000}
            onChange={(value) => set({ ...draft, [group]: { ...draft[group], [key]: value } })} />)}</div>
        </section>)}
        <section><h4>Vista previa de atributos</h4>
          {[1, 5, 10].map((level) => <p key={level}>Nivel {level} · {keys.map((key) =>
            `${labels[key]} ${draft.initial[key] + (level - 1) * draft.growth[key]}`).join(' · ')}</p>)}
        </section>
        <section><h4>Experiencia acumulada</h4>
          <div className="item-fields">{draft.experience.map((value, index) => <NumberField key={index}
            label={`Nivel ${index + 1}`} value={value} min={0} max={100000000}
            onChange={(xp) => set({ ...draft, experience: draft.experience.map((old, i) => i === index ? xp : old) })} />)}</div>
        </section>
      </>} />
  </div>;
}
