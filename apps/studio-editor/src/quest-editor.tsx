import { useState } from 'react';
import { formatCopper, QUEST_OBJECTIVES, QUEST_STATES, questDocument } from '@sherwood/shared';
import type { DialogueNode, ItemPage, ItemSummary, MapZone, MapZoneSummary, QuestDocument, QuestObjective, QuestReward, QuestState } from '@sherwood/shared';
import type { Navigate } from './asset-library.js';
import { npcPath, npcRows, questPath, questRows, useDirectory } from './encounter-data.js';
import type { NpcDraft, QuestDraft } from './encounter-data.js';
import { CatalogEditor, NumberField } from './encounter-editor.js';
import './quests.css';

type Choice = { id: string; name: string };
type Directory = { npcs: NpcDraft[]; items: ItemSummary[]; quests: QuestDraft[]; maps: MapZoneSummary[] };
const mapRows = (data: unknown) => { const { maps, hasMore } = data as { maps: MapZoneSummary[]; hasMore: boolean }; return { rows: maps, hasMore }; };
const itemRows = (data: unknown) => { const { items, hasMore } = data as ItemPage; return { rows: items, hasMore }; };
const states = Object.entries(QUEST_STATES) as [QuestState, string][];
const objectiveKinds = Object.entries(QUEST_OBJECTIVES) as [QuestObjective['kind'], string][];
const describeZone = (zone: MapZone) => zone.name || `Zona en (${zone.x}, ${zone.y})`;
const options = (values: Choice[]) => values.map(({ id, name }) => <option value={id} key={id}>{name}</option>);

function blankQuest(): QuestDocument {
  return {
    name: '', story: '', minLevel: 1, startNpcId: null, endNpcId: null, prerequisiteIds: [], objectives: [],
    rewards: { xp: 0, copper: 0, fixed: [], choices: [] }, dialogue: { entryId: null, nodes: [] },
  };
}

function Reference({ label, value, choices, onChange, optional = false }: {
  label: string; value: string; choices: Choice[]; onChange: (value: string) => void; optional?: boolean;
}) {
  return <label>{label}<select value={value} required={!optional} onChange={(event) => onChange(event.target.value)}>
    <option value="">{optional ? 'Ninguno' : 'Elige una opción'}</option>
    {value && !choices.some(({ id }) => id === value) && <option value={value}>Referencia no disponible</option>}
    {options(choices)}
  </select></label>;
}

function Link({ path, label, navigate }: { path: string; label: string; navigate: Navigate }) {
  return <a href={`#${path}`} onClick={(event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault(); navigate(() => { location.hash = path; });
  }}>{label}</a>;
}

function Objectives({ draft, set, npcs, enemies, directory }: {
  draft: QuestDocument; set: (next: QuestDocument) => void; npcs: Choice[]; enemies: Choice[]; directory: Directory;
}) {
  const [kind, setKind] = useState<QuestObjective['kind']>('defeat');
  const firstNpc = npcs[0], firstEnemy = enemies[0], firstItem = directory.items[0], firstMap = directory.maps[0];
  const available = { defeat: Boolean(firstEnemy), collect: Boolean(firstItem), talk: Boolean(firstNpc), explore: Boolean(firstMap?.zones.length) };
  function add() {
    const id = crypto.randomUUID();
    let row: QuestObjective | undefined;
    if (kind === 'defeat' && firstEnemy) row = { id, kind, npcId: firstEnemy.id, quantity: 1 };
    if (kind === 'collect' && firstItem) row = { id, kind, itemId: firstItem.id, quantity: 1, consume: true };
    if (kind === 'talk' && firstNpc) row = { id, kind, npcId: firstNpc.id, nodeId: null };
    if (kind === 'explore' && firstMap?.zones[0]) row = { id, kind, mapId: firstMap.id, zoneId: firstMap.zones[0].id };
    if (row) set({ ...draft, objectives: [...draft.objectives, row] });
  }
  return <details className="quest-group" open>
    <summary>Objetivos</summary>
    {draft.objectives.map((goal) => {
      const change = (next: QuestObjective) => set({ ...draft, objectives: draft.objectives.map((row) => row.id === next.id ? next : row) });
      const currentMap = goal.kind === 'explore' ? directory.maps.find(({ id }) => id === goal.mapId) : undefined;
      return <div key={goal.id} className="quest-row">
        <strong>{QUEST_OBJECTIVES[goal.kind]}</strong>
        <div className="item-fields">
          {goal.kind === 'defeat' && <Reference label="Enemigo" choices={enemies} value={goal.npcId} onChange={(npcId) => change({ ...goal, npcId })} />}
          {goal.kind === 'collect' && <Reference label="Objeto que recoger" choices={directory.items} value={goal.itemId}
            onChange={(itemId) => change({ ...goal, itemId })} />}
          {(goal.kind === 'defeat' || goal.kind === 'collect') && <NumberField label="Cantidad del objetivo" value={goal.quantity}
            min={1} max={10000} onChange={(quantity) => change({ ...goal, quantity })} />}
          {goal.kind === 'collect' && <label className="npc-check"><input type="checkbox" checked={goal.consume}
            onChange={(event) => change({ ...goal, consume: event.target.checked })} /> Consumir al entregar</label>}
          {goal.kind === 'talk' && <>
            <Reference label="NPC de conversación" choices={npcs} value={goal.npcId} onChange={(npcId) => change({ ...goal, npcId })} />
            <Reference label="Nodo que acredita la conversación" choices={draft.dialogue.nodes} value={goal.nodeId ?? ''} optional
              onChange={(nodeId) => change({ ...goal, nodeId: nodeId || null })} />
          </>}
          {goal.kind === 'explore' && <>
            <Reference label="Mapa que explorar" choices={directory.maps} value={goal.mapId}
              onChange={(mapId) => {
                const zoneId = directory.maps.find(({ id }) => id === mapId)?.zones[0]?.id ?? '';
                change({ ...goal, mapId, zoneId });
              }} />
            <Reference label="Zona que explorar" choices={currentMap?.zones.map((zone) => ({ id: zone.id, name: describeZone(zone) })) ?? []}
              value={goal.zoneId} onChange={(zoneId) => change({ ...goal, zoneId })} />
          </>}
        </div>
        <button type="button" className="quiet" onClick={() => set({ ...draft, objectives: draft.objectives.filter(({ id }) => id !== goal.id) })}>Quitar objetivo</button>
      </div>;
    })}
    <div className="asset-row">
      <label>Tipo de objetivo<select value={kind} onChange={(event) => setKind(event.target.value as QuestObjective['kind'])}>
        {objectiveKinds.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
      </select></label>
      <button type="button" className="quiet" disabled={!available[kind] || draft.objectives.length >= 32} onClick={add}>Añadir objetivo</button>
      {!available[kind] && <small>Crea primero la plantilla o habilita una zona en Mapas.</small>}
    </div>
  </details>;
}

function Rewards({ draft, set, items }: { draft: QuestDocument; set: (next: QuestDocument) => void; items: ItemSummary[] }) {
  const { rewards } = draft;
  const first = items[0];
  const update = (next: QuestDocument['rewards']) => set({ ...draft, rewards: next });
  return <details className="quest-group" open>
    <summary>Recompensas</summary>
    <div className="item-fields">
      <NumberField label="Experiencia (XP)" value={rewards.xp} min={0} max={1000000} onChange={(xp) => update({ ...rewards, xp })} />
      <NumberField label="Dinero (cobre)" value={rewards.copper} min={0} max={100000000} onChange={(copper) => update({ ...rewards, copper })} />
    </div>
    {([['fixed', 'Objetos fijos', 'Añadir recompensa fija'], ['choices', 'Alternativas (elige una)', 'Añadir alternativa']] as const).map(([key, title, add]) =>
      <div key={key} className="quest-reward">
        <h4>{title}</h4>
        {rewards[key].map((reward, index) => {
          const change = (next: QuestReward) => update({ ...rewards, [key]: rewards[key].map((row, position) => position === index ? next : row) });
          return <div key={index} className="item-fields">
            <Reference label="Objeto de recompensa" value={reward.itemId} choices={items} onChange={(itemId) => change({ ...reward, itemId })} />
            <NumberField label="Cantidad de recompensa" value={reward.quantity} min={1} max={10000} onChange={(quantity) => change({ ...reward, quantity })} />
            <button type="button" className="quiet" onClick={() => update({ ...rewards, [key]: rewards[key].filter((_, position) => position !== index) })}>Quitar recompensa</button>
          </div>;
        })}
        <button type="button" className="quiet" disabled={!first || rewards[key].length >= 16} onClick={() => {
          if (first) update({ ...rewards, [key]: [...rewards[key], { itemId: first.id, quantity: 1 }] });
        }}>{add}</button>
      </div>)}
  </details>;
}

function Dialogue({ draft, set }: { draft: QuestDocument; set: (next: QuestDocument) => void }) {
  const { dialogue } = draft;
  const [selected, setSelected] = useState('');
  const node = dialogue.nodes.find(({ id }) => id === selected) ?? dialogue.nodes[0];
  const update = (next: QuestDocument['dialogue']) => set({ ...draft, dialogue: next });
  const changeNode = (next: DialogueNode) => update({ ...dialogue, nodes: dialogue.nodes.map((row) => row.id === next.id ? next : row) });
  return <details className="quest-group" open>
    <summary>Diálogo</summary>
    <div className="asset-row">
      {node && <Reference label="Nodo que editas" value={node.id} choices={dialogue.nodes} onChange={setSelected} />}
      <button type="button" className="quiet" disabled={dialogue.nodes.length >= 32} onClick={() => {
        const id = crypto.randomUUID();
        const record = { id, name: `Nodo ${dialogue.nodes.length + 1}`, texts: { available: '', inProgress: '', ready: '' }, responses: [] };
        update({ entryId: dialogue.entryId ?? id, nodes: [...dialogue.nodes, record] }); setSelected(id);
      }}>Añadir nodo</button>
    </div>
    {node && <>
      <label>Nombre del nodo<input value={node.name} required maxLength={100}
        onChange={(event) => changeNode({ ...node, name: event.target.value })} /></label>
      <label className="npc-check"><input type="radio" name="quest-entry" checked={dialogue.entryId === node.id}
        onChange={() => update({ ...dialogue, entryId: node.id })} /> Nodo inicial</label>
      <div className="quest-dialog-texts">{states.map(([state, label]) => <label key={state}>Texto · {label}
        <textarea maxLength={2000} rows={2} value={node.texts[state]}
          onChange={(event) => changeNode({ ...node, texts: { ...node.texts, [state]: event.target.value } })} /></label>)}</div>
      {node.responses.map((response, index) => {
        const modify = (next: DialogueNode['responses'][number]) => changeNode({
          ...node, responses: node.responses.map((row, position) => position === index ? next : row),
        });
        return <div className="item-fields" key={index}>
          <label>Respuesta {index + 1}<input required value={response.text} maxLength={220}
            onChange={(event) => modify({ ...response, text: event.target.value })} /></label>
          <Reference label={`Destino de respuesta ${index + 1}`} value={response.destination}
            choices={[{ id: 'close', name: 'Cerrar conversación' }, ...dialogue.nodes]}
            onChange={(destination) => modify({ ...response, destination })} />
          <button type="button" className="quiet" onClick={() => changeNode({
            ...node, responses: node.responses.filter((_, position) => position !== index),
          })}>Quitar respuesta</button>
          {response.text.trim() && response.destination !== 'close' && !dialogue.nodes.some(({ id }) => id === response.destination) &&
            <p className="quest-branch-error">La respuesta {index + 1} del nodo «{node.name}» necesita un destino válido.</p>}
        </div>;
      })}
      <div className="asset-row">
        <button type="button" className="quiet" disabled={node.responses.length >= 12} onClick={() => changeNode({
          ...node, responses: [...node.responses, { text: '', destination: '' }],
        })}>Añadir respuesta</button>
        <button type="button" className="quiet" onClick={() => {
          const nodes = dialogue.nodes.filter(({ id }) => id !== node.id);
          update({ nodes, entryId: dialogue.entryId === node.id ? nodes[0]?.id ?? null : dialogue.entryId });
          setSelected('');
        }}>Quitar nodo</button>
      </div>
    </>}
  </details>;
}

function QuestPreview({ draft, directory, id, navigate }: {
  draft: QuestDocument; directory: Directory; id?: string; navigate: Navigate;
}) {
  const [state, setState] = useState<QuestState>('available');
  const [nodeId, setNodeId] = useState<string>();
  const [rewardChoice, setRewardChoice] = useState('');
  const node = draft.dialogue.nodes.find(({ id }) => id === nodeId) ?? draft.dialogue.nodes.find(({ id }) => id === draft.dialogue.entryId);
  const item = (id: string) => directory.items.find((entry) => entry.id === id)?.name ?? 'Objeto vinculado';
  const npc = (id: string) => directory.npcs.find((entry) => entry.id === id)?.document.name ?? 'NPC vinculado';
  const successors = id ? directory.quests.filter((quest) => quest.document.prerequisiteIds.includes(id)) : [];
  return <div className="quest-preview">
    <h3>Vista de jugador</h3>
    <h4>{draft.name || 'Misión sin título'}</h4>
    {draft.story && <p className="quest-story">{draft.story}</p>}
    <p>Nivel {draft.minLevel} · {draft.rewards.xp} XP · {formatCopper(draft.rewards.copper)}</p>
    {draft.rewards.fixed.length > 0 && <ul>{draft.rewards.fixed.map(({ itemId, quantity }, index) =>
      <li key={index}>{quantity} × {item(itemId)}</li>)}</ul>}
    {draft.rewards.choices.length > 0 && <Reference label="Elige una recompensa" value={rewardChoice} optional
      choices={draft.rewards.choices.map(({ itemId, quantity }, index) => ({ id: String(index), name: `${quantity} × ${item(itemId)}` }))}
      onChange={setRewardChoice} />}
    <div className="quest-preview-dialogue">
      <label>Estado simulado<select value={state} onChange={(event) => { setState(event.target.value as QuestState); setNodeId(undefined); }}>
        {states.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      {nodeId === 'close' ? <p role="status">Conversación terminada.</p> : node ? <>
        <strong>{node.name}</strong>
        <p role="status">{node.texts[state] || node.texts.available || 'Escribe el texto de este nodo.'}</p>
        <div className="asset-row">{node.responses.map((response, index) => <button type="button" key={index} className="quiet"
          disabled={response.destination !== 'close' && !draft.dialogue.nodes.some(({ id }) => id === response.destination)}
          onClick={() => setNodeId(response.destination)}>{response.text || `Respuesta ${index + 1}`}</button>)}</div>
      </> : <p>Añade un nodo inicial para probar la conversación.</p>}
      {nodeId && <button type="button" className="quiet" onClick={() => setNodeId(undefined)}>Volver al inicio</button>}
    </div>
    <div className="quest-references">
      <h4>Referencias</h4>
      <ul>
        {draft.startNpcId && <li>Inicia <Link path={`npcs/${draft.startNpcId}`} label={npc(draft.startNpcId)} navigate={navigate} /></li>}
        {draft.endNpcId && <li>Entrega a <Link path={`npcs/${draft.endNpcId}`} label={npc(draft.endNpcId)} navigate={navigate} /></li>}
        {draft.prerequisiteIds.map((required) => <li key={required}>Requiere <Link path={`quests/${required}`}
          label={directory.quests.find(({ id }) => id === required)?.document.name ?? 'Misión vinculada'} navigate={navigate} /></li>)}
        {draft.objectives.map((goal) => {
          const label = QUEST_OBJECTIVES[goal.kind];
          if (goal.kind === 'collect') return <li key={goal.id}>{label} {goal.quantity} × <Link path={`items/${goal.itemId}`} label={item(goal.itemId)} navigate={navigate} /></li>;
          if (goal.kind === 'explore') {
            const map = directory.maps.find(({ id }) => id === goal.mapId);
            const zone = map?.zones.find(({ id }) => id === goal.zoneId);
            return <li key={goal.id}>{label} <Link path={`maps/${goal.mapId}/${goal.zoneId}`}
              label={zone ? `${describeZone(zone)} · ${map?.name}` : 'Zona vinculada'} navigate={navigate} /></li>;
          }
          return <li key={goal.id}>{label} {goal.kind === 'defeat' ? `${goal.quantity} × ` : 'con '}
            <Link path={`npcs/${goal.npcId}`} label={npc(goal.npcId)} navigate={navigate} /></li>;
        })}
        {successors.map(({ id, document }) => <li key={id}>Continúa con <Link path={`quests/${id}`} label={document.name} navigate={navigate} /></li>)}
      </ul>
    </div>
  </div>;
}

function QuestFields({ draft, set, directory, id, navigate }: {
  draft: QuestDocument; set: (next: QuestDocument) => void; directory: Directory; id?: string; navigate: Navigate;
}) {
  const [prerequisite, setPrerequisite] = useState('');
  const active = directory.npcs.filter(({ document }) => !document.retired);
  const npcs = active.map(({ id, document }) => ({ id, name: document.name }));
  const enemies = active.filter(({ document }) => document.faction === 'hostile').map(({ id, document }) => ({ id, name: document.name }));
  const choices = directory.quests.filter((entry) => entry.id !== id && !draft.prerequisiteIds.includes(entry.id))
    .map(({ id, document }) => ({ id, name: document.name }));
  return <div className="quest-fields-layout"><div className="quest-fields-main">
    <label>Título de la misión<input required maxLength={100} value={draft.name} onChange={(event) => set({ ...draft, name: event.target.value })} /></label>
    <label>Historia<textarea maxLength={6000} rows={3} value={draft.story} onChange={(event) => set({ ...draft, story: event.target.value })} /></label>
    <div className="item-fields">
      <NumberField label="Nivel mínimo" value={draft.minLevel} min={1} max={100} onChange={(minLevel) => set({ ...draft, minLevel })} />
      <Reference label="NPC inicial" value={draft.startNpcId ?? ''} choices={npcs} optional onChange={(value) => set({ ...draft, startNpcId: value || null })} />
      <Reference label="NPC de entrega" value={draft.endNpcId ?? ''} choices={npcs} optional onChange={(value) => set({ ...draft, endNpcId: value || null })} />
    </div>
    <details className="quest-group" open>
      <summary>Misiones requeridas</summary>
      {draft.prerequisiteIds.map((required) => <div className="asset-row" key={required}>
        <span>{directory.quests.find(({ id }) => id === required)?.document.name ?? 'Misión vinculada'}</span>
        <button type="button" className="quiet" onClick={() => set({ ...draft, prerequisiteIds: draft.prerequisiteIds.filter((id) => id !== required) })}>Quitar requisito</button>
      </div>)}
      <div className="asset-row">
        <Reference label="Misión requerida" value={prerequisite} choices={choices} optional onChange={setPrerequisite} />
        <button type="button" className="quiet" disabled={!choices.some(({ id }) => id === prerequisite) || draft.prerequisiteIds.length >= 32}
          onClick={() => { set({ ...draft, prerequisiteIds: [...draft.prerequisiteIds, prerequisite] }); setPrerequisite(''); }}>Añadir requisito</button>
      </div>
    </details>
    <Objectives draft={draft} set={set} npcs={npcs} enemies={enemies} directory={directory} />
    <Rewards draft={draft} set={set} items={directory.items} />
    <Dialogue draft={draft} set={set} />
  </div>
    <QuestPreview draft={draft} directory={directory} id={id} navigate={navigate} />
  </div>;
}

export function QuestEditor({ navigation, initialId }: { navigation: { current: Navigate }; initialId?: string }) {
  const [refresh, setRefresh] = useState(0);
  const npcs = useDirectory(npcPath, npcRows);
  const items = useDirectory('/api/studio/items', itemRows);
  const quests = useDirectory(questPath, questRows, refresh);
  const maps = useDirectory('/api/studio/quest-zones', mapRows);
  const error = npcs.error || items.error || quests.error || maps.error;
  const directory = { npcs: npcs.items ?? [], items: items.items ?? [], quests: quests.items ?? [], maps: maps.items ?? [] };
  return <div className="encounter-editor quest-editor">
    {error && <p className="error" role="alert">{error}</p>}
    <CatalogEditor<QuestDocument> path={questPath} make={blankQuest} parse={(value) => questDocument.safeParse(value)}
      navigation={navigation} label="Nueva misión" initialId={initialId} onSaved={() => setRefresh((version) => version + 1)}
      describe={(doc) => `Nivel ${doc.minLevel} · ${doc.objectives.length} objetivos`}
      render={(draft, set, id) => <QuestFields draft={draft} set={set} directory={directory} id={id}
        navigate={(action) => navigation.current(action)} />} />
  </div>;
}
