import {
  themes,
  validateCard,
  validatePublication,
  type Card,
  type Edition,
  type Publication,
} from './content-model';
import { description, draw, loadArtwork, number } from './render';
import { downloadEdition, saveFile, toPng } from './downloads';

const element = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const button = (selector: string) => element<HTMLButtonElement>(selector);
const dialog = (selector: string) => element<HTMLDialogElement>(selector);
const message = (error: unknown) =>
  error instanceof Error ? error.message : 'Falha ao abrir a publicação.';
const params = new URLSearchParams(location.search);
const editions: Edition[] = JSON.parse(element('#editions').textContent!);
const target = params.get('export') ?? params.get('projeto') ?? editions[0].slug;
const saved = editions.find((item) => item.slug === target)!;
const edition: Edition = structuredClone(saved);
const preview = element<HTMLCanvasElement>('#preview');
const cardForm = element<HTMLFormElement>('#card-form');
const metadata = element<HTMLFormElement>('#metadata');
const isLocal = import.meta.env.DEV;
let index = 0;
let editingCard = true;
let saving = false;
const order = () => edition.publication.order;
const currentId = () => order()[index];
const currentCard = () => edition.cards[currentId()];
const images: HTMLCanvasElement[] = [];
const errors = new Map<string, string>();
const different = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);

function cardImage(card: Card, i: number) {
  const canvas = document.createElement('canvas');
  draw(canvas, card, i + 1, order().length);
  return canvas;
}

function exportSlides() {
  const main = document.createElement('main');
  main.dataset.export = edition.slug;
  order().forEach((id, i) => {
    const card = edition.cards[id];
    const canvas = cardImage(card, i);
    canvas.dataset.slide = id;
    canvas.dataset.alt = description(card);
    main.append(canvas);
  });
  document.body.replaceChildren(main);
}

function populate(form: HTMLFormElement, values: Card | Publication) {
  for (const [key, value] of Object.entries(values)) {
    const field = form.elements.namedItem(key);
    if (typeof value === 'string' && field && 'value' in field) field.value = value;
  }
}

function createRail() {
  order().forEach((id, i) => {
    const item = document.createElement('li');
    const select = document.createElement('button');
    let image: HTMLCanvasElement;
    try {
      image = cardImage(edition.cards[id], i);
    } catch (error) {
      errors.set(id, message(error));
      item.classList.add('invalid');
      image = document.createElement('canvas');
      image.width = 1080;
      image.height = 1350;
    }
    images.push(image);
    image.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    const role = document.createElement('small');
    role.textContent = number(i + 1) + '  /  ' + edition.cards[id].label;
    const title = document.createElement('strong');
    title.textContent = edition.cards[id].title;
    label.append(role, title);
    select.append(image, label);
    select.onclick = () => selectCard(i);
    item.append(select);
    element('#cards').append(item);
  });
  element('#count').textContent = String(order().length);
}

function selectCard(i: number) {
  index = i;
  populate(cardForm, currentCard());
  for (const [position, canvas] of images.entries()) {
    const entry = canvas.parentElement!;
    if (position === i) {
      entry.setAttribute('aria-current', 'true');
      entry.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } else entry.removeAttribute('aria-current');
  }
  button('#previous').disabled = index === 0;
  button('#next').disabled = index === order().length - 1;
  element('#position').textContent = number(index + 1) + ' / ' + number(order().length);
  updateCard();
}

function updateCard() {
  const card = currentCard();
  const thumb = images[index];
  const entry = thumb.parentElement!;
  entry.querySelector('strong')!.textContent = card.title;
  entry.classList.toggle('dirty', different(card, saved.cards[currentId()]));
  element('#color-name').textContent = themes[card.theme];
  try {
    const rendered = cardImage(card, index);
    rendered.setAttribute('aria-hidden', 'true');
    thumb.replaceWith(rendered);
    images[index] = rendered;
    preview.getContext('2d')!.drawImage(rendered, 0, 0);
    preview.setAttribute('role', 'img');
    preview.setAttribute('aria-label', description(card));
    errors.delete(currentId());
  } catch (error) {
    errors.set(currentId(), message(error));
    preview.getContext('2d')!.clearRect(0, 0, preview.width, preview.height);
    preview.setAttribute('aria-label', 'Prévia indisponível. ' + message(error));
    thumb.getContext('2d')!.clearRect(0, 0, thumb.width, thumb.height);
  }
  entry.closest('li')!.classList.toggle('invalid', errors.has(currentId()));
  preview.classList.toggle('invalid', errors.has(currentId()));
  button('#expand').disabled = errors.has(currentId());
  updateStatus();
}

function fileInfo() {
  return editingCard
    ? {
        path: 'cards/' + currentId() + '.json',
        original: saved.cards[currentId()],
        value: currentCard(),
      }
    : { path: 'publication.json', original: saved.publication, value: edition.publication };
}

function updateStatus(notice?: string) {
  const { original, value } = fileInfo();
  const dirty = different(original, value);
  const error = editingCard ? errors.get(currentId()) : null;
  const selector = editingCard ? '.panel' : '.editorial';
  const state = element(selector + ' .state');
  state.textContent = notice ?? error ?? (dirty ? 'Alterações pendentes' : '');
  state.classList.toggle('warning', !!error);
  button('#undo').disabled = !different(currentCard(), saved.cards[currentId()]);
  button(editingCard ? '#save-card' : '#save-meta').disabled =
    saving || !!error || (isLocal && !dirty);
  button('#history').disabled = saving;
}

async function save(event: SubmitEvent) {
  event.preventDefault();
  const { path, original, value } = fileInfo();
  const snapshot = structuredClone(value);
  if (saving) return;
  let notice: string | undefined;
  try {
    if ('order' in snapshot) validatePublication(snapshot);
    else validateCard(snapshot);
    if (!isLocal) {
      saveFile(
        path.split('/').pop()!,
        new Blob([JSON.stringify(snapshot, null, 2) + '\n'], { type: 'application/json' }),
      );
      notice = 'Substitua o JSON na pasta do carrossel.';
      return;
    }
    saving = true;
    updateStatus('Salvando…');
    const result = await fetch('/__editor/' + edition.slug + '/' + path, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ original, value: snapshot }),
    });
    if (!result.ok) throw new Error((await result.json()).error);
    Object.assign(original, snapshot);
    if (fileInfo().path === path && !different(snapshot, value)) {
      notice = 'Salvo no arquivo';
    }
  } catch (error) {
    notice = message(error);
  } finally {
    saving = false;
    updateStatus(fileInfo().path === path ? notice : undefined);
    images.forEach((image, i) => {
      const id = order()[i];
      image.parentElement!.classList.toggle('dirty', different(edition.cards[id], saved.cards[id]));
    });
  }
}

function route() {
  const section = ['#pesquisa', '#distribuicao'].includes(location.hash)
    ? location.hash
    : '#producao';
  editingCard = section === '#producao';
  for (const link of document.querySelectorAll('nav a')) {
    if (link.getAttribute('href') === section) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  element('#content').classList.toggle('writing', !editingCard);
  element('.editorial').hidden = editingCard;
  element('#phase').textContent = section === '#pesquisa' ? 'Pesquisa' : 'Distribuição';
  element('#research').hidden = section !== '#pesquisa';
  element('#distribution').hidden = section !== '#distribuicao';
  for (const textarea of metadata.querySelectorAll('textarea')) {
    textarea.disabled = Boolean(textarea.closest('[hidden]'));
  }
  element('#descriptions').replaceChildren(
    ...order().map((id) => {
      const li = document.createElement('li');
      li.textContent = description(edition.cards[id]);
      return li;
    }),
  );
  updateStatus();
}

interface Revision {
  subject: string;
  hash: string;
  value: Card | Publication;
}

async function compare() {
  const { path, original, value } = fileInfo();
  const box = dialog('#compare');
  const choices = element<HTMLSelectElement>('#versions');
  const versions: Revision[] = [{ subject: 'Arquivo salvo', hash: '', value: original }];
  choices.replaceChildren(new Option(versions[0].subject, '0'));
  const difference = element('#difference');
  const restore = button('#restore');
  element('#compare-name').textContent = editingCard
    ? 'Histórico do card ' + number(index + 1)
    : 'Histórico da publicação';
  function showRevision() {
    const chosen = versions[choices.selectedIndex].value;
    if ('order' in value && 'order' in chosen) {
      for (const [id, record] of [
        ['#before', chosen],
        ['#after', value],
      ] as const) {
        element(id).textContent = [record.research, record.sources, record.caption].join('\n\n');
      }
    } else if (!('order' in chosen) && !('order' in value)) {
      for (const [selector, card] of [
        ['#before', chosen],
        ['#after', value],
      ] as const) {
        const container = element(selector);
        try {
          container.replaceChildren(cardImage(card, index));
          if (chosen.alt !== value.alt) container.append(card.alt);
        } catch (error) {
          container.textContent = message(error);
        }
      }
      if (!element('#before canvas')) {
        difference.textContent = 'Escolha uma versão válida para restaurar.';
        restore.disabled = true;
        return;
      }
    }
    const fields =
      'order' in chosen
        ? { research: 'pesquisa', sources: 'fontes', caption: 'legenda' }
        : {
            title: 'título',
            body: 'texto',
            theme: 'cor',
            layout: 'composição',
            font: 'tipografia',
            alt: 'descrição',
          };
    const changes = Object.entries(fields).filter(
      ([key]) => Reflect.get(chosen, key) !== Reflect.get(value, key),
    );
    difference.textContent = changes.length
      ? 'Alterações em ' + changes.map(([, label]) => label).join(', ') + '.'
      : 'As versões são iguais.';
    restore.disabled = changes.length === 0;
  }
  restore.onclick = () => {
    const chosen = versions[choices.selectedIndex].value;
    if ('order' in chosen) {
      const { research, sources, caption } = chosen;
      Object.assign(edition.publication, { research, sources, caption });
      populate(metadata, edition.publication);
      updateStatus();
    } else {
      const { title, body, theme, layout, font, alt } = chosen;
      Object.assign(currentCard(), { title, body, theme, layout, font, alt });
      selectCard(index);
    }
    box.close();
  };
  choices.onchange = showRevision;
  showRevision();
  box.showModal();
  if (!isLocal) return;
  try {
    const result = await fetch('/__editor/' + edition.slug + '/' + path);
    const data = await result.json();
    if (!result.ok) throw new Error(data.error);
    if (!box.open || choices.onchange !== showRevision) return;
    for (const entry of data.versions as Revision[]) {
      choices.add(
        new Option(entry.hash.slice(0, 7) + ' · ' + entry.subject, String(versions.length)),
      );
      versions.push(entry);
    }
  } catch (error) {
    difference.textContent = message(error);
  }
}

function openDownloads() {
  const feedback = element('#feedback');
  const bundle = button('#bundle');
  const png = button('#png');
  const strip = element('#strip');
  feedback.textContent = '';
  strip.replaceChildren();
  dialog('#downloads').showModal();
  png.textContent = 'Baixar card ' + number(index + 1) + ' em PNG';
  png.disabled = errors.has(currentId());
  element('#package-info').textContent =
    order().length +
    ' PNGs de 1080 × 1350 px, legenda e textos alternativos.' +
    (different(saved, edition) ? ' Inclui as edições pendentes.' : '');
  bundle.disabled = true;
  try {
    validatePublication(edition.publication);
    order().forEach((id, i) => {
      try {
        strip.append(cardImage(edition.cards[id], i));
      } catch (error) {
        throw new Error('Card ' + number(i + 1) + ' — ' + message(error));
      }
    });
    bundle.disabled = false;
  } catch (error) {
    feedback.textContent = message(error);
  }
}

async function download(event: Event) {
  const control = event.currentTarget as HTMLButtonElement;
  control.disabled = true;
  try {
    if (control.id === 'png') {
      saveFile(edition.slug + '-' + number(index + 1) + '.png', await toPng(images[index]));
    } else {
      await downloadEdition(edition, images);
    }
  } catch (error) {
    element('#feedback').textContent = message(error);
  } finally {
    control.disabled = false;
  }
}

function start() {
  document.title = edition.publication.title + ' | Tech Creator';
  element('#studio').hidden = false;
  element('#project').textContent = edition.publication.title;
  element('#document-name').textContent = edition.publication.title;
  const choose = element<HTMLSelectElement>('#choose');
  if (editions.length > 1) {
    element('#project').hidden = true;
    choose.hidden = false;
    editions.forEach((item) => choose.add(new Option(item.publication.title, item.slug)));
    choose.value = edition.slug;
    choose.onchange = () => {
      location.search = new URLSearchParams({ projeto: choose.value }).toString();
      choose.value = edition.slug;
    };
  }
  if (!isLocal) {
    button('#save-card').textContent = 'Baixar JSON do card';
    button('#save-meta').textContent = 'Baixar JSON da publicação';
  }
  populate(metadata, edition.publication);
  createRail();
  selectCard(0);
  route();
  window.onhashchange = route;
  element('.skip-link').onclick = (event) => {
    event.preventDefault();
    element('#content').focus();
  };
  window.onbeforeunload = (event) => {
    if (different(edition, saved)) event.preventDefault();
  };
  cardForm.oninput = () => {
    Object.assign(currentCard(), Object.fromEntries(new FormData(cardForm)));
    updateCard();
  };
  metadata.oninput = () => {
    Object.assign(edition.publication, Object.fromEntries(new FormData(metadata)));
    updateStatus();
  };
  cardForm.onsubmit = save;
  metadata.onsubmit = save;
  button('#previous').onclick = () => selectCard(index - 1);
  button('#next').onclick = () => selectCard(index + 1);
  button('#undo').onclick = () => {
    edition.cards[currentId()] = structuredClone(saved.cards[currentId()]);
    selectCard(index);
  };
  button('#copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(edition.publication.caption);
      updateStatus('Legenda copiada');
    } catch {
      metadata.querySelector<HTMLTextAreaElement>('[name=caption]')!.select();
      updateStatus('Use o atalho de copiar.');
    }
  };
  button('#expand').onclick = () => {
    element('#large canvas').replaceWith(cardImage(currentCard(), index));
    dialog('#large').showModal();
  };
  button('#history').onclick = compare;
  button('#export').onclick = openDownloads;
  button('#png').onclick = download;
  button('#bundle').onclick = download;
  for (const close of document.querySelectorAll<HTMLButtonElement>('[data-close]')) {
    close.onclick = () => close.closest('dialog')!.close();
  }
}

async function init() {
  if (!edition) throw new Error('Publicação desconhecida.');
  await loadArtwork();
  if (params.has('export')) exportSlides();
  else start();
}
init().catch((error) => {
  element('#error').hidden = false;
  element('#error').textContent = message(error);
});
