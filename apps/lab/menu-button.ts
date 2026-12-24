/** Menu do Lab: o módulo e o Rive chegam no ponteiro sobre o botão ou no primeiro clique. */
export function initLabMenu(): void {
  const button = document.querySelector<HTMLAnchorElement>('[data-lab-menu-open]');
  if (!button) return;
  const load = (open?: boolean) => import('./lab-menu').then((m) => m.labMenu(open));
  button.onpointerenter = () => load();
  button.onclick = (event) => {
    event.preventDefault();
    // Sem o módulo, o link segue para a grade de estúdios da home.
    load(true).catch(() => location.assign(button.href));
  };
}
