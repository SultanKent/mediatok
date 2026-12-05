const STORAGE_KEY = 'kent.mods.v1';
const DEFAULTS = Object.freeze({
  autoScroll: false,
  clearMode: false,
  saver: false,
  reducedMotion: false,
  speed: 1,
  accent: 'lilac',
});
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const ACCENTS = ['lime', 'lilac', 'cyan'];
let state = readState();
let onChange = () => {};
let drawer;
let returnFocus;
let canPersist = true;

function normalize(value) {
  const source = value && typeof value === 'object' ? value : {};
  return {
    autoScroll: source.autoScroll === true,
    clearMode: source.clearMode === true,
    saver: source.saver === true,
    reducedMotion: source.reducedMotion === true,
    speed: SPEEDS.includes(Number(source.speed)) ? Number(source.speed) : 1,
    accent: ACCENTS.includes(source.accent) ? source.accent : 'lilac',
  };
}

function readState() {
  try {
    return normalize(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'));
  } catch {
    return { ...DEFAULTS };
  }
}

function commit(next) {
  state = normalize(next);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    canPersist = true;
  } catch {
    canPersist = false;
  }
  syncControls();
  onChange({ ...state });
}

export function getMods() {
  return { ...state };
}

export function setMod(key, value) {
  if (!Object.hasOwn(DEFAULTS, key)) return;
  commit({ ...state, [key]: value });
}

export function initMods(callback) {
  onChange = typeof callback === 'function' ? callback : () => {};
  return getMods();
}

const icons = {
  sliders: '<path d="M5 4v5m0 4v7M12 4v10m0 4v2M19 4v2m0 4v10"/><path d="M2 9h6m1 9h6m1-12h6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  autoplay: '<rect x="5" y="3" width="14" height="18" rx="4"/><path d="m10 9 5 3-5 3Z"/>',
  cinema: '<path d="M4 8V5a1 1 0 0 1 1-1h3m8 0h3a1 1 0 0 1 1 1v3M4 16v3a1 1 0 0 0 1 1h3m8 0h3a1 1 0 0 0 1-1v-3"/><rect x="8" y="8" width="8" height="8" rx="2"/>',
  leaf: '<path d="M20 4c0 8-2 14-9 14a7 7 0 0 1-7-7C4 4 12 4 20 4Z"/><path d="m4 20 10-10"/>',
  motion: '<path d="M3 8h5m-5 4h3m-3 4h5"/><circle cx="15" cy="12" r="6"/><path d="M15 9v3l2 1"/>',
  speed: '<path d="M5 18a9 9 0 1 1 14 0"/><path d="m12 12 4-4M4 12h2m12 0h2M12 4v2"/><circle cx="12" cy="12" r="1"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 2-2 2 2 0 0 0-.6-1.4A1.8 1.8 0 0 1 16 14h2a3 3 0 0 0 3-3c0-4.4-4-8-9-8Z"/><path d="M7.5 9h.01M11 6.5h.01M16 8h.01M6.5 14h.01" stroke-width="3"/>',
  bolt: '<path d="m13 2-9 12h7l-1 8 10-13h-7l1-7Z"/>',
  sparkle: '<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  reset: '<path d="M3 10a9 9 0 1 1 2 8M3 4v6h6"/>',
  chevron: '<path d="m7 10 5 5 5-5"/>',
  device: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M10 18h4"/>',
};

function icon(name, className = '') {
  return `<svg class="km-icon ${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
}

function toggle(key, name, description, symbol) {
  return `<div class="km-option">
    <span class="km-option-symbol">${icon(symbol)}</span>
    <div class="km-option-copy"><span class="km-option-name" id="km-${key}-label">${name}</span><p id="km-${key}-description">${description}</p></div>
    <button class="km-toggle" type="button" role="switch" aria-checked="false" aria-labelledby="km-${key}-label" aria-describedby="km-${key}-description" data-km-toggle="${key}"><span></span></button>
  </div>`;
}

function createDrawer() {
  drawer = document.createElement('dialog');
  drawer.className = 'km-drawer';
  drawer.setAttribute('aria-labelledby', 'km-title');
  drawer.innerHTML = `<div class="km-layout">
    <header class="km-header">
      <div class="km-eyebrow">${icon('sliders')} MEDIATOK LAB</div>
      <button class="km-close" type="button" data-km-close aria-label="Закрыть центр модов">${icon('close')}</button>
      <div class="km-title-line"><h2 id="km-title">Центр модов</h2><span class="km-count" aria-label="6 возможностей">6</span></div>
      <p>Твой просмотр — твои правила.</p>
    </header>
    <div class="km-content">
      <section class="km-presets" aria-labelledby="km-presets-title">
        <h3 id="km-presets-title">Одно касание. Другой вайб.</h3>
        <div class="km-preset-grid">
          <button class="km-preset" type="button" data-km-preset="vibe">${icon('sparkle')}<span>Ультравайб<small>Смотри без остановки</small></span></button>
          <button class="km-preset" type="button" data-km-preset="turbo">${icon('bolt')}<span>Турбо<small>Меньше нагрузки</small></span></button>
        </div>
      </section>
      <section class="km-section" aria-labelledby="km-view-title">
        <h3 id="km-view-title">ТВОЙ ПРОСМОТР</h3>
        ${toggle('autoScroll', 'Автоскролл', 'Следующий ролик сразу после текущего.', 'autoplay')}
        ${toggle('clearMode', 'Чистый экран', 'Скрой подписи и кнопки поверх видео.', 'cinema')}
        <div class="km-option km-option-speed">
          <span class="km-option-symbol">${icon('speed')}</span>
          <div class="km-option-copy"><label class="km-option-name" for="km-speed">Скорость</label><p>В твоём ритме.</p></div>
          <div class="km-select-wrap"><select class="km-speed" id="km-speed" aria-label="Скорость воспроизведения">${SPEEDS.map(speed => `<option value="${speed}">${String(speed).replace('.', ',')}×</option>`).join('')}</select>${icon('chevron')}</div>
        </div>
      </section>
      <section class="km-section" aria-labelledby="km-performance-title">
        <h3 id="km-performance-title">ЛЕГЧЕ И ПЛАВНЕЕ</h3>
        ${toggle('saver', 'Экономия трафика', 'Отключает предзагрузку видео.', 'leaf')}
        ${toggle('reducedMotion', 'Минимум анимаций', 'Спокойные переходы без лишнего движения.', 'motion')}
      </section>
      <section class="km-section km-color-section" aria-labelledby="km-color-title">
        <h3 id="km-color-title">ДОБАВЬ СВОЙ ЦВЕТ</h3>
        <div class="km-color-heading"><span class="km-option-symbol">${icon('palette')}</span><div class="km-option-copy"><span class="km-option-name">Акцент интерфейса</span><p>Какой сегодня настрой?</p></div></div>
        <div class="km-colors" role="group" aria-label="Акцент интерфейса">
          <button class="km-color" type="button" data-km-accent="lime" aria-pressed="false"><span class="km-swatch km-swatch-lime">${icon('check')}</span><span>Лайм</span></button>
          <button class="km-color" type="button" data-km-accent="lilac" aria-pressed="false"><span class="km-swatch km-swatch-lilac">${icon('check')}</span><span>Лиловый</span></button>
          <button class="km-color" type="button" data-km-accent="cyan" aria-pressed="false"><span class="km-swatch km-swatch-cyan">${icon('check')}</span><span>Лёд</span></button>
        </div>
      </section>
      <button class="km-reset" type="button" data-km-reset>${icon('reset')}Сбросить настройки</button>
    </div>
    <footer class="km-footer">${icon('device')}<span class="km-save-status" role="status">Настройки сохраняются на этом устройстве</span></footer>
  </div>`;
  document.body.append(drawer);
  drawer.addEventListener('click', event => {
    const target = event.target.closest('button');
    if (target?.hasAttribute('data-km-close')) drawer.close();
    if (target?.dataset.kmToggle) {
      const key = target.dataset.kmToggle;
      setMod(key, !state[key]);
    }
    if (target?.dataset.kmAccent) setMod('accent', target.dataset.kmAccent);
    if (target?.dataset.kmPreset === 'vibe') commit({ ...state, autoScroll: true, clearMode: false, saver: false, reducedMotion: false, speed: 1 });
    if (target?.dataset.kmPreset === 'turbo') commit({ ...state, autoScroll: false, clearMode: false, saver: true, reducedMotion: true, speed: 1 });
    if (target?.hasAttribute('data-km-reset')) commit({ ...DEFAULTS });
    if (event.target === drawer) {
      const rect = drawer.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) drawer.close();
    }
  });
  drawer.querySelector('#km-speed').addEventListener('change', event => setMod('speed', Number(event.target.value)));
  drawer.addEventListener('close', () => {
    if (returnFocus?.isConnected && typeof returnFocus.focus === 'function') returnFocus.focus({ preventScroll: true });
  });
  syncControls();
}

function syncControls() {
  if (!drawer) return;
  drawer.querySelectorAll('[data-km-toggle]').forEach(button => {
    button.setAttribute('aria-checked', String(state[button.dataset.kmToggle]));
  });
  drawer.querySelectorAll('[data-km-accent]').forEach(button => {
    button.setAttribute('aria-pressed', String(state.accent === button.dataset.kmAccent));
  });
  drawer.querySelector('#km-speed').value = String(state.speed);
  const vibe = state.autoScroll && !state.clearMode && !state.saver && !state.reducedMotion && state.speed === 1;
  const turbo = !state.autoScroll && !state.clearMode && state.saver && state.reducedMotion && state.speed === 1;
  drawer.querySelector('[data-km-preset="vibe"]').setAttribute('aria-pressed', String(vibe));
  drawer.querySelector('[data-km-preset="turbo"]').setAttribute('aria-pressed', String(turbo));
  drawer.querySelector('.km-save-status').textContent = canPersist ? 'Настройки сохраняются на этом устройстве' : 'Настройки действуют до закрытия вкладки';
}

export function openMods() {
  if (!drawer) createDrawer();
  if (drawer.open) return;
  returnFocus = document.activeElement;
  syncControls();
  drawer.showModal();
  drawer.querySelector('[data-km-close]').focus({ preventScroll: true });
}
