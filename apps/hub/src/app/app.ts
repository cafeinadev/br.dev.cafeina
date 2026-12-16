import { Component, afterNextRender, signal } from '@angular/core';

@Component({
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  protected readonly login = signal<string | null>(null);
  protected readonly loading = signal(true);
  protected readonly feedback = signal('');

  constructor() {
    afterNextRender(async () => {
      const error = new URLSearchParams(location.search).get('auth');
      if (error === 'config')
        this.feedback.set('O login com GitHub ainda precisa ser configurado.');
      if (error === 'failed') this.feedback.set('Não foi possível entrar. Tente novamente.');
      if (error === 'denied') this.feedback.set('Esta conta não tem acesso a este HUB.');
      try {
        const response = await fetch('/api/session', { cache: 'no-store' });
        if (!response.ok) throw new Error('Session unavailable');
        const session: { login: string | null } = await response.json();
        this.login.set(session.login);
      } catch {
        this.feedback.set('Não foi possível verificar sua sessão.');
      } finally {
        this.loading.set(false);
      }
    });
  }
}
