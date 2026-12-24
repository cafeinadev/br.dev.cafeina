import { initLabMenu } from '../menu-button';

const section = document.querySelector<HTMLElement>('#css-experimental');

if (section) {
  void import('../native-frontier')
    .then(({ mountNativeFrontier }) => {
      mountNativeFrontier(section);
    })
    .catch(() => {
      // Os exemplos estáticos e o código permanecem visíveis se o módulo opcional falhar.
    });
}

document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    void import('../command-palette').then(({ openCommandPalette }) => {
      openCommandPalette({
        trigger: document.activeElement instanceof HTMLElement ? document.activeElement : null,
      });
    });
  }
});

document.addEventListener('click', (e) => {
  const trigger = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-cmd-open]');
  if (!trigger) return;
  e.preventDefault();
  void import('../command-palette').then(({ openCommandPalette }) => {
    openCommandPalette({ trigger });
  });
});

initLabMenu();
