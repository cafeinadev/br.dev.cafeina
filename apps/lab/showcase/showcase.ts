import { initLabMenu } from '../menu-button';

let loaded = false;
const load = () => {
  if (loaded) return;
  loaded = true;
  void import('../showcase-studio').then((m) => m.mountShowcase(document));
};

const hero = document.querySelector('#showreel-hero');
if (hero && 'IntersectionObserver' in window) {
  const io = new IntersectionObserver((entries) => {
    if (!entries[0]?.isIntersecting) return;
    io.disconnect();
    load();
  });
  io.observe(hero);
} else {
  load();
}

const openCmd = (trigger: HTMLElement | null) => {
  void import('../command-palette').then((m) => m.openCommandPalette({ trigger }));
};

document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openCmd(document.activeElement instanceof HTMLElement ? document.activeElement : null);
  }
});

document.addEventListener('click', (e) => {
  const trigger = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-cmd-open]');
  if (!trigger) return;
  e.preventDefault();
  openCmd(trigger);
});

initLabMenu();
