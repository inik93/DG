const MODULE_ID = 'last-equation-rus';
const CONTENT_VERSION = '2.1.1';
const GM_ROLE = 2;

function canImportContent() {
  return Boolean(game.user?.isGM || (game.user?.role ?? 0) >= GM_ROLE);
}

async function loadJSON(file) {
  const response = await fetch(`modules/${MODULE_ID}/content/${encodeURIComponent(file)}`);
  if (!response.ok) throw new Error(`Не удалось загрузить ${file}`);
  return response.json();
}

function moduleFlags(sourceId, sourceFile, extra = {}) {
  return {[MODULE_ID]: {sourceId, sourceFile, schemaVersion: 1, managed: true, ...extra}};
}

function ownership(value, fallback = 2) {
  return value ?? {default: fallback};
}

function findDocument(collection, sourceId, sourceFile = null, name = null) {
  return collection.find(doc => {
    const flags = doc.getFlag?.(MODULE_ID) ?? {};
    if (flags.sourceId === sourceId) return true;
    // Legacy releases used either `source` or `sourceFile`.
    if (sourceFile && (flags.source === sourceFile || flags.sourceFile === sourceFile)) {
      if (!name || doc.name === name) return true;
    }
    // Prefer the document name when older releases used one shared source file.
    return Boolean(name && doc.name === name && !sourceFile);
  });
}

async function upsertDocument(collection, DocumentClass, data, sourceId, managedFields, sourceFile = null) {
  const existing = findDocument(collection, sourceId, sourceFile, data.name);
  if (!existing) return DocumentClass.create(data);
  const update = {...managedFields};
  if (data.name && existing.name !== data.name) update.name = data.name;
  await existing.update(update);
  return existing;
}

function actorData(actor) {
  return {
    name: actor.name,
    type: actor.type,
    system: actor.system,
    prototypeToken: actor.prototypeToken,
    ownership: ownership(actor.ownership),
    flags: moduleFlags(actor.sourceId, 'actors.json', actor.flags?.[MODULE_ID] ?? {})
  };
}

async function upsertActors(content) {
  const refs = new Map();
  for (const actor of content.actors ?? []) {
    const data = actorData(actor);
    const existing = findDocument(game.actors, actor.sourceId, 'actors.json', actor.name);
    const doc = await upsertDocument(game.actors, Actor, data, actor.sourceId, {system: data.system, prototypeToken: data.prototypeToken, flags: data.flags}, 'actors.json');
    refs.set(actor.sourceId, doc);
  }
  return refs;
}

async function upsertItems(content) {
  const refs = new Map();
  for (const item of content.items ?? []) {
    const data = {name: item.name, type: item.type, system: item.system, ownership: ownership(item.ownership), flags: moduleFlags(item.sourceId, 'items.json', item.flags?.[MODULE_ID] ?? {})};
    const doc = await upsertDocument(game.items, Item, data, item.sourceId, {system: data.system, flags: data.flags}, 'items.json');
    refs.set(item.sourceId, doc);
  }
  return refs;
}

function journalPages(pages) {
  return (pages ?? []).map(page => ({name: page.name, type: page.type ?? 'text', text: {content: page.text ?? ''}}));
}

async function upsertJournal(data, sourceFile, sourceId, defaultOwnership = 2) {
  const payload = {name: data.name, pages: journalPages(data.pages), ownership: ownership(data.ownership, defaultOwnership), flags: moduleFlags(sourceId, sourceFile)};
  return upsertDocument(game.journal, JournalEntry, payload, sourceId, {pages: payload.pages, flags: payload.flags}, sourceFile);
}

async function upsertJournals() {
  const files = ['00_Краткий_обзор.json','01_Хронология_и_таймер.json','02_Улики_и_узлы.json','03_Локации.json','04_NPC_и_угрозы.json','05_Сцены_для_чтения.json','06_Финал_и_варианты.json','07_Материалы_игрокам.json','08_История_и_аномалия.json','09_Операция_Иапетус.json','10_Расследование_и_сцены.json'];
  for (const file of files) {
    const data = await loadJSON(file);
    await upsertJournal(data, file, `journal-${file}`);
  }
  const locations = await loadJSON('locations.json');
  for (const location of locations.locations ?? []) {
    await upsertJournal({name: `Локация — ${location.name}`, pages: [{name: 'Описание', text: `<h2>${location.name}</h2><p>${location.publicDescription}</p><h3>Улики</h3><p>${(location.clues ?? []).join(', ')}</p><h3>Для ведущего</h3><p>${location.gmSecrets}</p>`}]}, 'locations.json', `location-${location.sourceId}`);
  }
  const handouts = await loadJSON('handouts.json');
  for (const handout of handouts.handouts ?? []) await upsertJournal({name: handout.name, pages: [{name: 'Материал', text: handout.text}], ownership: handout.ownership}, 'handouts.json', `handout-${handout.sourceId}`, 1);
}

async function upsertTables(content) {
  const refs = new Map();
  for (const table of content.tables ?? []) {
    const results = table.results.map((text, index) => ({text, type: 'text', weight: 1, range: [index + 1, index + 1]}));
    const data = {name: table.name, formula: table.formula, results, ownership: {default: 2}, flags: moduleFlags(table.sourceId, 'tables.json')};
    const doc = await upsertDocument(game.tables, RollTable, data, table.sourceId, {formula: data.formula, results: data.results, flags: data.flags}, 'tables.json');
    refs.set(table.sourceId, doc);
  }
  return refs;
}

async function upsertScenes(content, actors) {
  for (const scene of content.scenes ?? []) {
    const notes = (scene.noteData ?? []).map(note => ({...note, flags: moduleFlags(note.sourceId ?? `${scene.sourceId}-note`, 'scenes.json')}));
    const tokens = (scene.tokens ?? []).flatMap(token => {
      const actor = token.actorSourceId ? actors.get(token.actorSourceId) : null;
      if (token.actorSourceId && !actor) {
        console.warn(`[${MODULE_ID}] Пропущен токен без Actor: ${token.actorSourceId}`);
        return [];
      }
      return [{name: token.name ?? actor?.name ?? 'Токен', actorId: actor?.id, x: token.x ?? 100, y: token.y ?? 100, texture: token.texture ?? {src: 'icons/svg/mystery-man.svg'}, disposition: token.disposition ?? 0}];
    });
    const data = {name: scene.name, width: scene.width, height: scene.height, padding: scene.padding, grid: scene.grid, background: scene.background, notes, tokens, ownership: {default: 2}, flags: moduleFlags(scene.sourceId ?? `scene-${scene.name}`, 'scenes.json')};
    await upsertDocument(game.scenes, Scene, data, data.flags[MODULE_ID].sourceId, {notes: data.notes, tokens: data.tokens, flags: data.flags}, 'scenes.json');
  }
}

async function upsertMacros() {
  for (const file of ['Таймер_2_28_13.json','Случайная_улика.json']) {
    const data = await loadJSON(file);
    const payload = {name: data.name, type: data.type, command: data.command, img: 'icons/svg/dice-target.svg', ownership: {default: 2}, flags: moduleFlags(`macro-${file}`, file)};
    await upsertDocument(game.macros, Macro, payload, `macro-${file}`, {command: payload.command, flags: payload.flags});
  }
}

async function importContent() {
  if (!canImportContent()) return;
  const manifest = await loadJSON('manifest.json');
  if (manifest.schemaVersion !== 1) throw new Error(`Неподдерживаемая схема контента: ${manifest.schemaVersion}`);
  const actors = await upsertActors(await loadJSON(manifest.actorFile));
  await upsertItems(await loadJSON(manifest.itemFile));
  await upsertJournals();
  await upsertTables(await loadJSON(manifest.tableFile));
  await upsertScenes(await loadJSON('scenes.json'), actors);
  await upsertMacros();
  await game.settings.set(MODULE_ID, 'importVersion', manifest.contentVersion ?? CONTENT_VERSION);
  ui.notifications.info(`Последнее уравнение: контент ${manifest.contentVersion ?? CONTENT_VERSION} импортирован/обновлён.`);
}

Hooks.once('init', () => {
  game.settings.register(MODULE_ID, 'importVersion', {scope: 'world', config: false, type: String, default: ''});
});

Hooks.once('ready', async () => {
  if (!canImportContent()) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Импортировать/обновить «Последнее уравнение»';
  button.title = 'Доступно ведущему и помощнику ведущего';
  button.style.cssText = 'position:fixed;bottom:12px;left:12px;z-index:1000;width:auto;padding:6px 10px;';
  button.addEventListener('click', async () => {
    button.disabled = true;
    try { await importContent(); }
    catch (error) { console.error(`[${MODULE_ID}]`, error); ui.notifications.error(error.message); }
    finally { button.disabled = false; }
  });
  document.body.appendChild(button);
});
