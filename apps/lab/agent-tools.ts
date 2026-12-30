/**
 * Ferramentas para agentes de IA em /lab/html-vivo/#agentes (WebMCP). O agente mexe nos mesmos
 * controles que a pessoa, e cada chamada aparece no diário da página.
 *
 * Três ferramentas são registradas aqui. A quarta, `preparar-pedido`, é o próprio formulário com os
 * atributos `toolname` e `tooldescription`: o navegador preenche os campos e a pessoa confirma.
 *
 * A proposta ainda muda. O Chrome 149 a 159 usa `document.modelContext`, e o rascunho de 29/12/2026
 * já fala em `window.toolManager`. Só `registerAll` conhece esses nomes. Uma exceção lançada numa
 * ferramenta chega ao agente sem o motivo, então os erros voltam como resposta, em `erro`.
 */
import type { MugStage, MugState } from './html-canvas';

interface ToolResult {
  erro?: string;
  [key: string]: unknown;
}
interface AgentTool {
  name: string;
  description: string;
  inputSchema: object;
  annotations?: { readOnlyHint?: boolean; untrustedContentHint?: boolean };
  run(input: Record<string, unknown>): ToolResult | Promise<ToolResult>;
}
interface ModelContext extends EventTarget {
  registerTool(tool: object, options: { signal: AbortSignal }): Promise<void> | void;
}
interface AgentSubmitEvent extends SubmitEvent {
  agentInvoked?: boolean;
  respondWith?(response: Promise<unknown>): void;
}

const COLORS = ['grafite', 'amarelo', 'branco'] as const;
const VIEWS = ['mesa', 'tela'] as const;
const NAME_MAX = 10;
const YAW_MAX = 42;
const LOG_MAX = 20;
const ORDER = 'preparar-pedido';

const includes = <T extends string>(list: readonly T[], value: unknown): value is T =>
  list.includes(value as T);
const list = (items: readonly string[]) => items.join(', ');

function createTools(mug: MugStage, reveal: () => void): AgentTool[] {
  return [
    {
      name: 'ver-caneca',
      description:
        'Lê a caneca que está na tela: nome impresso, cor, luz do estúdio e se a cena 3D está aberta. Traz também as cores disponíveis.',
      inputSchema: { type: 'object', properties: {} },
      // O nome pode ter sido digitado por qualquer pessoa.
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      run: () => ({ ...mug.state(), cores: COLORS }),
    },
    {
      name: 'personalizar-caneca',
      description:
        'Muda a caneca na hora. Envie só o que a pessoa pediu para mudar: o resto continua como está.',
      inputSchema: {
        type: 'object',
        properties: {
          nome: {
            type: 'string',
            description: `Nome impresso, com até ${NAME_MAX} caracteres. Vazio tira o nome.`,
          },
          cor: { type: 'string', enum: COLORS, description: 'Cor da caneca.' },
          luz: { type: 'boolean', description: 'Luz do estúdio acesa (true) ou apagada (false).' },
        },
      },
      annotations: { untrustedContentHint: true },
      run({ nome, cor, luz }) {
        const next: Partial<MugState> = {};
        if (nome !== undefined) {
          const text = typeof nome === 'string' ? nome.trim() : null;
          if (text === null) return { erro: 'O nome precisa ser um texto.' };
          const size = text.length;
          if (size > NAME_MAX)
            return { erro: `O nome tem ${size} caracteres, e cabem ${NAME_MAX}. Peça um menor.` };
          next.nome = text;
        }
        if (cor !== undefined) {
          if (!includes(COLORS, cor)) return { erro: `As cores são: ${list(COLORS)}.` };
          next.cor = cor;
        }
        if (luz !== undefined) {
          if (typeof luz !== 'boolean') return { erro: 'A luz aceita true ou false.' };
          next.luz = luz;
        }
        if (!Object.keys(next).length) return { erro: 'Informe nome, cor ou luz.' };
        mug.customize(next);
        return { ...mug.state() };
      },
    },
    {
      name: 'mostrar-em-3d',
      description:
        'Mostra a caneca à pessoa em 3D. Na primeira vez, baixa a cena e leva alguns segundos. Use quando ela quiser ver o resultado.',
      inputSchema: {
        type: 'object',
        properties: {
          vista: {
            type: 'string',
            enum: VIEWS,
            description: 'mesa mostra a caneca e o computador; tela aproxima do formulário.',
          },
          giro: {
            type: 'number',
            minimum: -YAW_MAX,
            maximum: YAW_MAX,
            description: `Giro da câmera em graus, de -${YAW_MAX} a ${YAW_MAX}.`,
          },
        },
      },
      annotations: { untrustedContentHint: true },
      async run({ vista, giro }) {
        if (vista !== undefined && !includes(VIEWS, vista))
          return { erro: `As vistas são: ${list(VIEWS)}.` };
        if (giro !== undefined && !(typeof giro === 'number' && Math.abs(giro) <= YAW_MAX))
          return { erro: `O giro vai de -${YAW_MAX} a ${YAW_MAX} graus.` };
        reveal();
        const failure = await mug.show(vista ?? 'mesa', giro);
        return failure ? { erro: `A cena não abriu: ${failure}.` } : { ...mug.state() };
      },
    },
  ];
}

/** Todas ou nenhuma: se uma for recusada, as outras saem junto. */
async function registerAll(
  tools: AgentTool[],
  call: (tool: AgentTool, input: Record<string, unknown>) => Promise<ToolResult>,
): Promise<'ausente' | 'pronto' | 'recusado'> {
  const context = (document as { modelContext?: ModelContext }).modelContext;
  if (!context) return 'ausente';
  const batch = new AbortController();
  try {
    await Promise.all(
      tools.map(({ run: _run, ...tool }, i) =>
        context.registerTool(
          {
            ...tool,
            execute: (input?: Record<string, unknown>) => call(tools[i]!, input ?? {}),
          },
          { signal: batch.signal },
        ),
      ),
    );
    return 'pronto';
  } catch {
    batch.abort();
    return 'recusado';
  }
}

const SUPPORT = {
  ausente:
    'Este navegador ainda não tem WebMCP. A demonstração usa as mesmas ações, num roteiro fixo e sem IA.',
  pronto:
    'Este navegador tem WebMCP: um agente já pode usar as quatro ações desta página. A demonstração é um roteiro fixo, sem IA.',
  recusado:
    'O navegador recusou as ações desta página. A demonstração continua, num roteiro fixo e sem IA.',
};

export async function mountAgentTools(section: HTMLElement, mug: MugStage): Promise<void> {
  const $ = <T extends Element>(selector: string) => section.querySelector<T>(selector)!;
  const support = $<HTMLElement>('#ag-support');
  const play = $<HTMLButtonElement>('#ag-play');
  const log = $<HTMLElement>('#ag-log');
  const entries = $<HTMLOListElement>('#ag-log ol');
  const order = $<HTMLFormElement>('#ag-order');
  const amount = $<HTMLInputElement>('#ag-amount');
  const note = $<HTMLInputElement>('#ag-note');
  const confirm = $<HTMLButtonElement>('#ag-confirm');
  const orderStatus = $<HTMLElement>('#ag-order-status');
  const layout = document.getElementById('hv-layout')!;
  const badge = document.getElementById('hv-agent')!;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  const scrollTo = (element: HTMLElement) =>
    element.scrollIntoView({ behavior: reduced.matches ? 'auto' : 'smooth', block: 'center' });

  let badgeTimer = 0;
  const write = (
    who: string,
    name: string,
    input: object | null,
    result: string,
    error = false,
  ) => {
    log.querySelector('.ag-log__empty')?.remove();
    const item = document.createElement('li');
    item.toggleAttribute('data-error', error);
    const title = document.createElement('p');
    const tool = document.createElement('code');
    tool.textContent = name;
    title.append(`${who} · `, tool);
    item.append(title);
    // Tudo o que vem do agente entra como texto, nunca como HTML.
    if (input && Object.keys(input).length) {
      const sent = document.createElement('p');
      sent.textContent = `Pediu: ${JSON.stringify(input)}`;
      item.append(sent);
    }
    const answer = document.createElement('p');
    answer.textContent = result;
    item.append(answer);
    entries.append(item);
    while (entries.children.length > LOG_MAX) entries.firstElementChild!.remove();
    log.scrollTop = log.scrollHeight;
    badge.textContent = `${who}: ${name}`;
    badge.hidden = false;
    clearTimeout(badgeTimer);
    badgeTimer = window.setTimeout(() => (badge.hidden = true), 5000);
  };

  const describe = (result: ToolResult) => {
    if (result.erro) return result.erro;
    const { nome, cor, luz, cena } = result as unknown as MugState;
    return `Cor ${cor}, ${nome ? `nome ${nome}` : 'sem nome'}, luz ${luz ? 'acesa' : 'apagada'}, cena 3D ${cena}.`;
  };
  const call = async (who: string, tool: AgentTool, input: Record<string, unknown>) => {
    const result = await tool.run(input);
    write(who, tool.name, input, describe(result), Boolean(result.erro));
    return result;
  };

  // --- Pedido: o formulário é a ferramenta; só o clique da pessoa conclui ---
  const waiting = (on: boolean) => order.toggleAttribute('data-waiting', on);
  const askPerson = (who: string) => {
    waiting(true);
    orderStatus.textContent = 'Pedido preenchido. Confira os campos e confirme.';
    write(who, ORDER, Object.fromEntries(new FormData(order)), 'Preenchido. Falta você confirmar.');
  };
  order.addEventListener('submit', (event: AgentSubmitEvent) => {
    event.preventDefault();
    const { nome, cor } = mug.state();
    const count = amount.valueAsNumber;
    const text = note.value.trim();
    const summary = `${count} ${count === 1 ? 'caneca' : 'canecas'} (${cor}, ${
      nome ? `com o nome ${nome}` : 'sem nome'
    })${text ? `. Observação: ${text}` : ''}`;
    waiting(false);
    orderStatus.textContent = `Confirmado por você: ${summary}. Demonstração: nada foi vendido nem enviado.`;
    write('Você', ORDER, null, `Confirmou ${summary}.`);
    if (event.agentInvoked)
      event.respondWith?.(
        Promise.resolve({ confirmado: true, demonstracao: true, pedido: summary }),
      );
  });
  order.addEventListener('input', () => waiting(false));

  const context = (document as { modelContext?: ModelContext }).modelContext;
  const isOrder = (event: Event) => (event as Event & { toolName?: string }).toolName === ORDER;
  context?.addEventListener('toolactivated', (event) => {
    if (isOrder(event)) askPerson('Agente');
  });
  context?.addEventListener('toolcancel', (event) => {
    if (!isOrder(event)) return;
    waiting(false);
    orderStatus.textContent = 'O agente desistiu do pedido. Nada foi confirmado.';
    write('Agente', ORDER, null, 'Cancelou.');
  });

  const tools = createTools(mug, () => scrollTo(layout));
  const state = await registerAll(tools, (tool, input) => call('Agente', tool, input));
  section.dataset.webmcp = state;
  support.textContent = SUPPORT[state];

  // --- Demonstração: as mesmas funções, numa ordem fixa ---
  const [see, customize, show] = tools as [AgentTool, AgentTool, AgentTool];
  const pause = () => new Promise((done) => setTimeout(done, 1600));
  play.hidden = false;
  play.addEventListener('click', async () => {
    play.disabled = true;
    try {
      await call('Roteiro', see, {});
      await call('Roteiro', show, { vista: 'mesa' });
      await pause();
      await call('Roteiro', customize, { cor: 'amarelo' });
      await pause();
      await call('Roteiro', customize, { nome: 'Ana' });
      await pause();
      amount.value = '12';
      note.value = 'Entregar na recepção';
      askPerson('Roteiro');
      scrollTo(order);
      confirm.focus({ preventScroll: true });
    } finally {
      play.disabled = false;
    }
  });
}
