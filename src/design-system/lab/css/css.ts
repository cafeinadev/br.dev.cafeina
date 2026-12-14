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

export {};
