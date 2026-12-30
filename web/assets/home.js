// Previously the tracker lived at both / and /index.html. Preserve shared
// runs, selected layers, stops and old view links without loading Leaflet here.
function openSavedLink() {
  const url = new URL(location.href);
  const trackerView = ['#explore', '#plan', '#notices', '#about'].includes(url.hash);
  const selection = ['route', 'routes', 'run', 'stop'].some(key => url.searchParams.has(key));
  if (trackerView || selection) {
    const tracker = new URL('./tracker.html', url);
    tracker.search = url.search;
    tracker.hash = trackerView ? url.hash : '#explore';
    location.replace(tracker.href);
  }
}
openSavedLink();
window.addEventListener('hashchange', openSavedLink);

const menu = document.getElementById('toggle');
const header = menu.closest('header');
function toggle(open) {
  menu.setAttribute('aria-expanded', String(open));
  menu.textContent = open ? 'Close' : 'Menu';
}
menu.hidden = false;
menu.addEventListener('click', () => toggle(menu.getAttribute('aria-expanded') !== 'true'));
document.addEventListener('click', event => {
  if (event.target !== menu) toggle(false);
});
header.addEventListener('focusout', event => {
  if (!header.contains(event.relatedTarget)) toggle(false);
});
header.addEventListener('keydown', event => {
  if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
    toggle(false);
    menu.focus();
  }
});
