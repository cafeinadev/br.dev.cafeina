/** Menu do Lab: o módulo e o Rive chegam no ponteiro sobre o botão ou no primeiro clique. Toda página chama. */
export function initLabMenu(): void {
  // Métricas de campo (#207): só no domínio publicado, para o preview e os testes ficarem offline.
  if (location.hostname === 'lab.cafeina.dev.br') import('./field-vitals').catch(() => {});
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
