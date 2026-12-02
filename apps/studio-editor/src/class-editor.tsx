import { useState } from 'react';
import { classDocument, skillDocument } from '@sherwood/shared';
import type { AssetPage, ClassDocument, SkillDocument } from '@sherwood/shared';
import type { Navigate } from './asset-library.js';
import { CatalogEditor, NumberField } from './encounter-editor.js';
import { useDirectory } from './encounter-data.js';

const labels = { health: 'Salud base', power: 'Recurso', stamina: 'Aguante', strength: 'Fuerza', agility: 'Agilidad', intellect: 'Intelecto' } as const;
const keys = Object.keys(labels) as (keyof typeof labels)[];
const newClass = (): ClassDocument => ({
  name: '', icon: null, resource: 'mana',
  initial: { health: 100, power: 100, stamina: 0, strength: 10, agility: 10, intellect: 10 },
  growth: { health: 10, power: 5, stamina: 0, strength: 1, agility: 1, intellect: 1 },
  experience: Array.from({ length: 10 }, (_, i) => i * i * 100),
});
const iconRows = (data: unknown) => {
  const { assets, hasMore } = data as AssetPage;
  return { rows: assets, hasMore };
};

export function ClassEditor({ navigation, initialId }: { navigation: { current: Navigate }; initialId?: string }) {
  const [section, setSection] = useState<'classes' | 'skills'>('classes');
  const icons = useDirectory('/api/studio/assets?category=icon', iconRows);
  return <div className="encounter-editor">
    <div className="asset-row" role="group" aria-label="Catálogos">
      <button type="button" className="quiet" aria-pressed={section === 'classes'}
        onClick={() => navigation.current(() => setSection('classes'))}>Clases</button>
      <button type="button" className="quiet" aria-pressed={section === 'skills'}
        onClick={() => navigation.current(() => setSection('skills'))}>Habilidades</button>
    </div>
    {icons.error && <p className="error" role="alert">{icons.error}</p>}
    {section === 'skills' ? <SkillEditor navigation={navigation} /> : <CatalogEditor<ClassDocument> path="/api/studio/classes" navigation={navigation} initialId={initialId}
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
          <p>Salud máxima = salud base + 10 por punto de aguante. La progresión por nivel aún no se aplica en el juego.</p>
          {[1, 5, 10].map((level) => <p key={level}>Nivel {level} · {keys.map((key) =>
            `${labels[key]} ${draft.initial[key] + (level - 1) * draft.growth[key]}`).join(' · ')} · Salud máxima {draft.initial.health + (level - 1) * draft.growth.health + 10 * (draft.initial.stamina + (level - 1) * draft.growth.stamina)}</p>)}
        </section>
        <section><h4>Experiencia acumulada</h4>
          <div className="item-fields">{draft.experience.map((value, index) => <NumberField key={index}
            label={`Nivel ${index + 1}`} value={value} min={0} max={100000000}
            onChange={(xp) => set({ ...draft, experience: draft.experience.map((old, i) => i === index ? xp : old) })} />)}</div>
        </section>
      </>} />}
  </div>;
}

const effectNames = { physical: 'Daño físico', magic: 'Daño mágico', heal: 'Curación', status: 'Estado temporal' } as const;
function newEffect(kind: SkillDocument['effect']['kind']): SkillDocument['effect'] {
  return kind === 'status' ? { kind, durationMs: 5000, stacks: 1, renewal: 'refresh' } : { kind, amount: 10 };
}
function SkillEditor({ navigation }: { navigation: { current: Navigate } }) {
  const blank = (): SkillDocument => ({ name: '', target: 'enemy', range: 3, cost: 10, castMs: 0,
    cooldownMs: 1000, gcdMs: 1000, effect: newEffect('physical') });
  return <CatalogEditor<SkillDocument> path="/api/studio/skills" navigation={navigation}
    label="Nueva habilidad" make={blank} parse={(value) => skillDocument.safeParse(value)}
    describe={(value) => effectNames[value.effect.kind]}
    render={(draft, set) => <>
      <label>Nombre de habilidad<input required maxLength={100} value={draft.name}
        onChange={(event) => set({ ...draft, name: event.target.value })} /></label>
      <label>Objetivo<select value={draft.target} onChange={(event) => set({ ...draft, target: event.target.value as SkillDocument['target'] })}>
        <option value="enemy">Enemigo</option><option value="ally">Aliado</option><option value="self">Propio personaje</option>
      </select></label>
      <div className="item-fields">
        <NumberField label="Alcance en celdas" value={draft.range} min={0} max={100} step={0.25} onChange={(range) => set({ ...draft, range })} />
        <NumberField label="Coste de recurso" value={draft.cost} min={0} max={100000} onChange={(cost) => set({ ...draft, cost })} />
        <NumberField label="Lanzamiento en ms" value={draft.castMs} min={0} max={600000} onChange={(castMs) => set({ ...draft, castMs })} />
        <NumberField label="Reutilización en ms" value={draft.cooldownMs} min={0} max={3600000} onChange={(cooldownMs) => set({ ...draft, cooldownMs })} />
        <NumberField label="Reutilización global en ms" value={draft.gcdMs} min={0} max={600000} onChange={(gcdMs) => set({ ...draft, gcdMs })} />
      </div>
      <label>Efecto<select value={draft.effect.kind} onChange={(event) =>
        set({ ...draft, effect: newEffect(event.target.value as SkillDocument['effect']['kind']) })}>
        {Object.entries(effectNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      {draft.effect.kind === 'status' ? <div className="item-fields">
        <NumberField label="Duración en ms" value={draft.effect.durationMs} min={1} max={3600000}
          onChange={(durationMs) => { if (draft.effect.kind === 'status') set({ ...draft, effect: { ...draft.effect, durationMs } }); }} />
        <NumberField label="Acumulaciones máximas" value={draft.effect.stacks} min={1} max={100}
          onChange={(stacks) => { if (draft.effect.kind === 'status') set({ ...draft, effect: { ...draft.effect, stacks } }); }} />
        <label>Al reaplicar<select value={draft.effect.renewal} onChange={(event) => {
          if (draft.effect.kind === 'status') set({ ...draft, effect: { ...draft.effect, renewal: event.target.value as 'refresh' | 'extend' | 'keep' } });
        }}><option value="refresh">Renovar duración</option><option value="extend">Sumar duración</option><option value="keep">Conservar duración</option></select></label>
      </div> : <NumberField label="Cantidad" value={draft.effect.amount} min={1} max={1000000}
        onChange={(amount) => { if (draft.effect.kind !== 'status') set({ ...draft, effect: { ...draft.effect, amount } }); }} />}
    </>} />;
}
