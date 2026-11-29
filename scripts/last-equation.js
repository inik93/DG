const MODULE_ID = 'last-equation-rus';

function canImportContent() {
  // GM and Trusted/Moderator roles may run the importer.
  return Boolean(game.user?.isGM || (game.user?.role ?? 0) >= 2);
}

async function loadJSON(file) {
  const response = await fetch(`modules/${MODULE_ID}/content/${encodeURIComponent(file)}`);
  if (!response.ok) throw new Error(`Не удалось загрузить ${file}`);
  return response.json();
}

async function importContent() {
  if (!canImportContent()) return;
  const marker = game.settings.get(MODULE_ID, 'imported');
  if (marker) {
    ui.notifications.info('Контент уже импортирован в этот мир.');
    return;
  }
  const journalFiles = [
    '00_Краткий_обзор.json','01_Хронология_и_таймер.json','02_Улики_и_узлы.json',
    '03_Локации.json','04_NPC_и_угрозы.json','05_Сцены_для_чтения.json',
    '06_Финал_и_варианты.json','07_Материалы_игрокам.json'
  ];
  for (const file of journalFiles) {
    const data = await loadJSON(file);
    const pages = data.pages.map(page => ({name: page.name, type: page.type, text: {content: page.text}}));
    await JournalEntry.create({name: data.name, pages, folder: null, ownership: {default: 2}, flags: {[MODULE_ID]: {source: file}}});
  }
  const sceneData = await loadJSON('scenes.json');
  for (const scene of sceneData.scenes) {
    await Scene.create({name: scene.name, width: scene.width, height: scene.height, padding: scene.padding, grid: scene.grid, background: scene.background, notes: scene.notes, ownership: {default: 2}, flags: {[MODULE_ID]: {source: 'scenes.json'}}});
  }
  for (const file of ['Таймер_2_28_13.json','Случайная_улика.json']) {
    const data = await loadJSON(file);
    await Macro.create({name: data.name, type: data.type, command: data.command, img: 'icons/svg/dice-target.svg', ownership: {default: 2}, flags: {[MODULE_ID]: {source: file}}});
  }
  await game.settings.set(MODULE_ID, 'imported', true);
  ui.notifications.info('Последнее уравнение: журналы, сцены и макросы импортированы.');
}

Hooks.once('init', () => {
  game.settings.register(MODULE_ID, 'imported', {scope: 'world', config: false, type: Boolean, default: false});
});

Hooks.once('ready', () => {
  if (!canImportContent()) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Импортировать «Последнее уравнение»';
  button.title = 'Доступно ведущему и помощнику ведущего';
  button.style.cssText = 'position:fixed;bottom:12px;left:12px;z-index:1000;width:auto;padding:6px 10px;';
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      await importContent();
    } catch (error) {
      console.error(error);
      ui.notifications.error(error.message);
      button.disabled = false;
    }
  });
  document.body.appendChild(button);
});
