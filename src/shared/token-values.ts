const rootStyles = getComputedStyle(document.documentElement);

export function readToken(name: string) {
  return rootStyles.getPropertyValue(name).trim();
}
