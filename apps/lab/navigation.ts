// Os testes integrados ainda montam as páginas em /lab/.
export function publicHref(path: string): string {
  if (!import.meta.env.STANDALONE_LAB) return path;
  return path.startsWith('/lab/') ? path.slice(4) : 'https://design-system.cafeina.dev.br' + path;
}
