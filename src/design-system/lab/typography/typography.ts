const section = document.querySelector<HTMLElement>('#kinetic-typography');

if (section) {
  void import('../kinetic-typography')
    .then(({ mountKineticTypography }) => {
      mountKineticTypography(section);
    })
    .catch(() => {
      // O texto estático permanece visível se o módulo opcional falhar.
    });
}
