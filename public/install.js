const button = document.querySelector('#install');
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
if (ios || /Android/.test(navigator.userAgent)) {
  document.querySelector(ios ? '#ios' : '#android').open = true;
}
let promptEvent;
function installed() {
  promptEvent = null;
  button.hidden = true;
  document.querySelector('#guides').hidden = true;
  document.querySelector('#intro').textContent = 'MEDIATOK уже установлен. Открой ленту или запусти приложение с главного экрана.';
}
if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) installed();
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  promptEvent = event;
  button.hidden = false;
});
button.addEventListener('click', async () => {
  const event = promptEvent;
  if (!event) return;
  promptEvent = null;
  button.hidden = true;
  try { await event.prompt(); } catch { /* Browser menu instructions stay visible. */ }
});
window.addEventListener('appinstalled', installed);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
