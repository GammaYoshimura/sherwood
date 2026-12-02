import { APPEARANCES, CHARACTER_LIMIT, CLASSES, characterInput, credentials } from '@sherwood/shared';
import type { Account, CharacterProfile, OriginCatalog } from '@sherwood/shared';
import { ApiError, currentAccount, renewSession, request } from './api.js';
import './style.css';

const authPanel = document.querySelector<HTMLElement>('#auth')!;
const authForm = document.querySelector<HTMLFormElement>('#auth-form')!;
const authHeading = document.querySelector<HTMLElement>('#auth-heading')!;
const authSwitch = document.querySelector<HTMLButtonElement>('#auth-switch')!;
const authError = document.querySelector<HTMLElement>('#auth-error')!;
const logout = document.querySelector<HTMLButtonElement>('#logout')!;
const loading = document.querySelector<HTMLElement>('#loading')!;
const charactersPanel = document.querySelector<HTMLElement>('#characters')!;
const characterList = document.querySelector<HTMLUListElement>('#character-list')!;
const characterStatus = document.querySelector<HTMLElement>('#character-status')!;
const characterForm = document.querySelector<HTMLFormElement>('#character-form')!;
const confirmation = document.querySelector<HTMLDialogElement>('#delete-confirmation')!;
const game = document.querySelector<HTMLElement>('#game')!;
const connection = document.querySelector<HTMLElement>('#connection')!;

const classNames = new Map<string, string>(Object.entries(CLASSES));
const appearances = new Map<string, { name: string; color: number }>(Object.entries(APPEARANCES));
const classSelect = characterForm.querySelector<HTMLSelectElement>('[name=classId]')!;
const factionSelect = characterForm.querySelector<HTMLSelectElement>('[name=factionId]')!;
const raceSelect = characterForm.querySelector<HTMLSelectElement>('[name=raceId]')!;
let origins: OriginCatalog = [];
const spriteSelect = characterForm.querySelector<HTMLSelectElement>('[name=spriteId]')!;
const appearancePreview = document.querySelector<HTMLElement>('#appearance-preview')!;
for (const [id, label] of classNames) classSelect.add(new Option(label, id));
for (const [id, appearance] of appearances) spriteSelect.add(new Option(appearance.name, id));

function chooseRace() {
  const faction = origins.find((item) => item.id === factionSelect.value);
  const race = faction?.races.find((item) => item.id === raceSelect.value);
  classSelect.replaceChildren();
  for (const item of race?.classes ?? []) classSelect.add(new Option(item.name, item.id));
  updatePreview();
}
function chooseFaction() {
  const faction = origins.find((item) => item.id === factionSelect.value);
  raceSelect.replaceChildren();
  for (const race of faction?.races ?? []) raceSelect.add(new Option(race.name, race.id));
  chooseRace();
}
factionSelect.addEventListener('change', chooseFaction);
raceSelect.addEventListener('change', chooseRace);

let registering = false;
let entering = false;
let deleteTarget: CharacterProfile | undefined;
let stopWorld: (() => void) | undefined;

function swatch(id: string) {
  const dot = document.createElement('span');
  dot.className = 'swatch';
  dot.setAttribute('aria-hidden', 'true');
  dot.style.backgroundColor = `#${(appearances.get(id)?.color ?? 0x94d3cf).toString(16).padStart(6, '0')}`;
  return dot;
}

function updatePreview() {
  document.querySelector<HTMLElement>('#creation-portrait')!.style.setProperty('--appearance-color', `#${(appearances.get(spriteSelect.value)?.color ?? 0x94d3cf).toString(16).padStart(6, '0')}`);
  appearancePreview.replaceChildren(swatch(spriteSelect.value),
    `${classNames.get(classSelect.value) ?? classSelect.selectedOptions[0]?.textContent ?? 'Clase'} · ${appearances.get(spriteSelect.value)?.name ?? 'Apariencia'}`);
}

function closeWorld() {
  stopWorld?.();
  stopWorld = undefined;
  game.hidden = true;
}

function showAuth(message = '') {
  closeWorld();
  registering = false;
  changeAuthMode();
  loading.hidden = true;
  charactersPanel.hidden = true;
  logout.hidden = true;
  authPanel.hidden = false;
  authError.textContent = message;
  authHeading.focus();
}

function showError(error: unknown, target: HTMLElement) {
  const message = error instanceof ApiError ? error.message : 'No se pudo conectar. Inténtalo de nuevo.';
  if (target !== authError && error instanceof ApiError && error.status === 401) showAuth(message);
  else target.textContent = message;
}

function changeAuthMode() {
  const action = registering ? 'Crear cuenta' : 'Entrar';
  const password = authForm.querySelector<HTMLInputElement>('[name=password]')!;
  authHeading.textContent = action;
  document.querySelector<HTMLElement>('#auth-submit')!.textContent = action;
  document.querySelector<HTMLElement>('#password-hint')!.hidden = !registering;
  password.autocomplete = registering ? 'new-password' : 'current-password';
  authSwitch.textContent = registering ? 'Ya tengo una cuenta' : 'Crear una cuenta';
  authError.textContent = '';
}

function action(label: string, callback: () => void, variant = '') {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.className = variant;
  button.addEventListener('click', callback);
  return button;
}

function renderRoster(characters: CharacterProfile[]) {
  characterList.replaceChildren();
  characterForm.hidden = characters.length >= CHARACTER_LIMIT;
  if (!characters.length) {
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = 'Tu viaje aún no ha comenzado. Crea tu primer personaje.';
    characterList.append(empty);
  }
  for (const character of characters) {
    const row = document.createElement('li');
    row.className = 'character';
    const description = document.createElement('div');
    const name = document.createElement('strong');
    const details = document.createElement('small');
    name.textContent = character.name;
    details.textContent = `${classNames.get(character.classId) ?? character.classId} · ${appearances.get(character.spriteId)?.name ?? character.spriteId}`;
    description.append(name, details);
    const actions = document.createElement('div');
    actions.className = 'character-actions';
    actions.append(
      action('Jugar', () => void enterWorld(character)),
      action('Borrar', () => {
        deleteTarget = character;
        confirmation.returnValue = '';
        document.querySelector<HTMLElement>('#delete-message')!.textContent = `Se borrará a ${character.name}.`;
        confirmation.showModal();
      }, 'quiet'),
    );
    row.append(swatch(character.spriteId), description, actions);
    characterList.append(row);
  }
}

async function showCharacters(message = '') {
  closeWorld();
  loading.hidden = true;
  authPanel.hidden = true;
  logout.hidden = false;
  charactersPanel.hidden = false;
  characterForm.hidden = true;
  characterList.replaceChildren();
  characterStatus.textContent = 'Cargando personajes…';
  document.querySelector<HTMLElement>('#characters-heading')!.focus();
  try {
    const [characters, catalog] = await Promise.all([
      request<CharacterProfile[]>('/api/characters', 'GET', undefined, true),
      request<OriginCatalog>('/api/character-origins', 'GET', undefined, true),
    ]);
    origins = catalog;
    document.querySelector<HTMLElement>('#faction-label')!.hidden = !origins.length;
    document.querySelector<HTMLElement>('#race-label')!.hidden = !origins.length;
    if (origins.length) {
      factionSelect.replaceChildren(...origins.map((faction) => new Option(faction.name, faction.id)));
      for (const faction of origins) for (const race of faction.races) for (const item of race.classes) classNames.set(item.id, item.name);
      chooseFaction();
    } else {
      classSelect.replaceChildren(...Object.entries(CLASSES).map(([id, name]) => new Option(name, id)));
    }
    renderRoster(characters);
    characterStatus.textContent = message;
  } catch (error) {
    showError(error, characterStatus);
    if (!charactersPanel.hidden) {
      const retry = document.createElement('li');
      retry.append(action('Reintentar', () => void showCharacters()));
      characterList.append(retry);
    }
  }
}

async function enterWorld(character: CharacterProfile) {
  if (entering) return;
  entering = true;
  characterStatus.textContent = 'Cargando el mapa…';
  try {
    const { startWorld } = await import('./game.js');
    if (charactersPanel.hidden) return;
    game.hidden = false;
    charactersPanel.hidden = true;
    document.querySelector<HTMLElement>('#playing')!.textContent = character.name;
    document.querySelector<HTMLElement>('#unit-player-name')!.textContent = character.name;
    document.querySelector<HTMLElement>('#portrait-initials')!.textContent = character.name.slice(0, 2).toUpperCase();
    document.querySelector<HTMLElement>('#player-portrait')!.style.setProperty('--portrait-color', `#${(appearances.get(character.spriteId)?.color ?? 0x94d3cf).toString(16).padStart(6, '0')}`);
    stopWorld = startWorld(character.id, connection, renewSession, (reason) => {
      if (reason === 'session') showAuth('Tu sesión ha caducado. Vuelve a entrar.');
      else void showCharacters({
        replaced: 'Este personaje se abrió en otra pestaña.',
        deleted: 'Este personaje ya no está disponible.',
        unavailable: 'No se pudo conectar al mapa. Vuelve a intentarlo.',
      }[reason]);
    });
  } catch (error) {
    showError(error, characterStatus);
  } finally {
    entering = false;
  }
}

authSwitch.addEventListener('click', () => {
  registering = !registering;
  changeAuthMode();
});
authForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const data = credentials.safeParse(Object.fromEntries(new FormData(authForm)));
  if (!data.success) {
    authError.textContent = data.error.issues[0]?.message ?? 'Revisa los datos.';
    return;
  }
  const fields = authForm.querySelector('fieldset')!;
  fields.disabled = authSwitch.disabled = true;
  authError.textContent = '';
  void request<Account>(`/api/auth/${registering ? 'register' : 'login'}`, 'POST', data.data)
    .then(() => { authForm.reset(); return showCharacters(); })
    .catch((error: unknown) => showError(error, authError))
    .finally(() => { fields.disabled = authSwitch.disabled = false; });
});

characterForm.addEventListener('input', updatePreview);
characterForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = Object.fromEntries(new FormData(characterForm));
  if (!origins.length) { delete form.factionId; delete form.raceId; }
  const data = characterInput.safeParse(form);
  if (!data.success) {
    characterStatus.textContent = data.error.issues[0]?.message ?? 'Revisa los datos.';
    return;
  }
  const fields = characterForm.querySelector('fieldset')!;
  fields.disabled = true;
  void request<CharacterProfile>('/api/characters', 'POST', data.data, true)
    .then((character) => {
      characterForm.reset();
      updatePreview();
      return showCharacters(`${character.name} está listo para jugar.`);
    })
    .catch((error: unknown) => showError(error, characterStatus))
    .finally(() => { fields.disabled = false; });
});

confirmation.addEventListener('close', () => {
  const character = deleteTarget;
  deleteTarget = undefined;
  if (confirmation.returnValue !== 'delete' || !character) return;
  void request<void>(`/api/characters/${character.id}`, 'DELETE', undefined, true)
    .then(() => showCharacters(`${character.name} se ha borrado.`))
    .catch((error: unknown) => showError(error, characterStatus));
});

document.querySelector('#back')!.addEventListener('click', () => void showCharacters());
logout.addEventListener('click', () => {
  logout.disabled = true;
  void request<void>('/api/auth/logout', 'POST')
    .then(() => showAuth('Has cerrado sesión.'))
    .catch((error: unknown) => showError(error, game.hidden ? characterStatus : connection))
    .finally(() => { logout.disabled = false; });
});

updatePreview();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || logout.hidden || logout.disabled) return;
  void currentAccount().catch((error: unknown) => {
    if (error instanceof ApiError && error.status === 401) showAuth(error.message);
  });
});
const sessionCheck = currentAccount();
const sessionTimeout = new Promise<never>((_, reject) => {
  window.setTimeout(() => reject(new Error('timeout')), 5000);
});
void Promise.race([sessionCheck, sessionTimeout]).then(() => showCharacters()).catch((error: unknown) => {
  showAuth(error instanceof ApiError && error.status === 401 ? '' : 'No se pudo comprobar tu sesión. Vuelve a intentarlo.');
});
