import {
  autumnPalette,
  baselinePortrait,
  fidelityCriteria,
  lightingLabels,
  modelComparisons,
  portraitStyles,
  type PortraitStyle,
} from './portrait-data';

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function mountPortraitStudio(section: HTMLElement): void {
  const stage = section.querySelector<HTMLElement>('#portrait-compare-stage');
  const beforeImg = section.querySelector<HTMLImageElement>('#portrait-before-img');
  const afterImg = section.querySelector<HTMLImageElement>('#portrait-after-img');
  const afterBadge = section.querySelector<HTMLElement>('#portrait-after-badge');
  const rangeInput = section.querySelector<HTMLInputElement>('#portrait-compare-range');
  const compareStatus = section.querySelector<HTMLElement>('#portrait-compare-status');
  const presetButtons = section.querySelectorAll<HTMLButtonElement>('[data-compare-preset]');

  const lightingSelect = section.querySelector<HTMLSelectElement>('#portrait-filter-lighting');
  const lensSelect = section.querySelector<HTMLSelectElement>('#portrait-filter-lens');
  const framingSelect = section.querySelector<HTMLSelectElement>('#portrait-filter-framing');
  const filterReset = section.querySelector<HTMLButtonElement>('#portrait-filter-reset');
  const filterStatus = section.querySelector<HTMLElement>('#portrait-filter-status');

  const gallery = section.querySelector<HTMLElement>('[data-portrait-gallery]');
  const paletteList = section.querySelector<HTMLElement>('[data-palette-list]');
  const specsList = section.querySelector<HTMLElement>('[data-portrait-specs]');
  const fidelityList = section.querySelector<HTMLElement>('[data-portrait-fidelity]');
  const fidelitySummary = section.querySelector<HTMLElement>('#portrait-fidelity-summary');

  const promptEl = section.querySelector<HTMLElement>('[data-portrait-prompt]');
  const paramsEl = section.querySelector<HTMLElement>('[data-portrait-params]');
  const modelEl = section.querySelector<HTMLElement>('[data-portrait-model]');
  const copyPromptBtn = section.querySelector<HTMLButtonElement>('#portrait-copy-prompt');
  const copyStatus = section.querySelector<HTMLElement>('#portrait-copy-status');

  const compareSelectA = section.querySelector<HTMLSelectElement>('#portrait-compare-a');
  const compareSelectB = section.querySelector<HTMLSelectElement>('#portrait-compare-b');
  const compareBoard = section.querySelector<HTMLElement>('[data-model-comparison]');

  if (
    !stage ||
    !beforeImg ||
    !afterImg ||
    !rangeInput ||
    !gallery ||
    !paletteList ||
    !specsList ||
    !fidelityList
  ) {
    return;
  }

  let activeStyle: PortraitStyle = portraitStyles[1] ?? portraitStyles[0];
  let compareValue = Number(rangeInput.value) || 50;
  let copyTimer: number | undefined;

  const setCompare = (value: number) => {
    compareValue = Math.min(100, Math.max(0, Math.round(value)));
    stage.style.setProperty('--compare', `${compareValue}%`);
    rangeInput.value = String(compareValue);
    if (compareStatus) {
      compareStatus.textContent = `Comparador em ${compareValue}% · Antes: ${baselinePortrait.name} · Depois: ${activeStyle.name}.`;
    }
  };

  const renderPalette = () => {
    const activeSet = new Set(activeStyle.paletteColors);
    paletteList.innerHTML = autumnPalette
      .map((swatch) => {
        const isActive = activeSet.has(swatch.id);
        const roleLabel = swatch.role === 'recommended' ? 'Outono Profundo' : 'Evitar';
        return `
          <li class="portrait-swatch${isActive ? ' is-active' : ''}" data-role="${swatch.role}">
            <span class="portrait-swatch__chip" style="background:${swatch.hex}" aria-hidden="true"></span>
            <span class="portrait-swatch__meta">
              <strong>${escapeHtml(swatch.name)}</strong>
              <span>${swatch.hex} · ${isActive ? 'Em uso neste retrato' : roleLabel}</span>
            </span>
          </li>`;
      })
      .join('');
  };

  const renderSpecsAndFidelity = () => {
    if (afterImg) {
      afterImg.src = activeStyle.src;
      afterImg.alt = activeStyle.alt;
    }
    if (afterBadge) {
      afterBadge.textContent = `${activeStyle.name} · ${activeStyle.lens}`;
    }

    specsList.innerHTML = `
      <div><dt>Direção</dt><dd>${escapeHtml(activeStyle.name)}</dd></div>
      <div><dt>Aplicação</dt><dd>${escapeHtml(activeStyle.application)}</dd></div>
      <div><dt>Iluminação</dt><dd>${escapeHtml(activeStyle.lighting)}</dd></div>
      <div><dt>Lente simulada</dt><dd>${escapeHtml(activeStyle.lens)} (${escapeHtml(activeStyle.aperture)})</dd></div>
      <div><dt>Enquadramento</dt><dd>${escapeHtml(activeStyle.framingLabel)} · ${activeStyle.aspectRatio}</dd></div>
      <div><dt>Figurino</dt><dd>${escapeHtml(activeStyle.wardrobe)}</dd></div>
    `;

    const totalScore = fidelityCriteria.reduce(
      (sum, item) => sum + activeStyle.fidelityScores[item.id],
      0,
    );
    if (fidelitySummary) {
      fidelitySummary.textContent = `${activeStyle.name}: ${totalScore}/${fidelityCriteria.length * 5} pts · ${activeStyle.fidelityNote}`;
    }

    fidelityList.innerHTML = fidelityCriteria
      .map((criterion) => {
        const score = activeStyle.fidelityScores[criterion.id];
        const pct = (score / 5) * 100;
        return `
          <li class="portrait-fidelity__item">
            <div class="portrait-fidelity__head">
              <strong>${escapeHtml(criterion.label)}</strong>
              <span>${score}/5</span>
            </div>
            <div class="portrait-fidelity__bar" aria-hidden="true">
              <span style="width:${pct}%"></span>
            </div>
            <p>${escapeHtml(criterion.detail)}</p>
          </li>`;
      })
      .join('');

    if (promptEl) promptEl.textContent = activeStyle.prompt;
    if (paramsEl) paramsEl.textContent = activeStyle.parameters;
    if (modelEl) modelEl.textContent = activeStyle.model;

    renderPalette();
    setCompare(compareValue);
  };

  const getFilteredStyles = () => {
    const lightingFilter = lightingSelect?.value ?? 'all';
    const lensFilter = lensSelect?.value ?? 'all';
    const framingFilter = framingSelect?.value ?? 'all';

    return portraitStyles.filter((style) => {
      if (lightingFilter !== 'all' && style.lightingGroup !== lightingFilter) return false;
      if (lensFilter !== 'all' && style.lens !== lensFilter) return false;
      if (framingFilter !== 'all' && style.framing !== framingFilter) return false;
      return true;
    });
  };

  const renderGallery = () => {
    const filtered = getFilteredStyles();
    if (filterStatus) {
      filterStatus.textContent =
        filtered.length === portraitStyles.length
          ? `${portraitStyles.length} direções fotográficas disponíveis.`
          : `${filtered.length} de ${portraitStyles.length} direções correspondem aos filtros.`;
    }

    if (!filtered.length) {
      gallery.innerHTML = `
        <p class="portrait-gallery__empty">
          Nenhuma direção combina todos os filtros atuais. Use <strong>Limpar filtros</strong> para ver as 8 direções.
        </p>`;
      return;
    }

    if (!filtered.some((style) => style.id === activeStyle.id)) {
      activeStyle = filtered[0];
      renderSpecsAndFidelity();
    }

    gallery.innerHTML = filtered
      .map((style) => {
        const selected = style.id === activeStyle.id;
        return `
          <button
            type="button"
            class="portrait-card"
            data-portrait-id="${style.id}"
            aria-pressed="${String(selected)}"
          >
            <img src="${style.src}" alt="${escapeHtml(style.alt)}" width="800" height="1000" loading="lazy" />
            <span class="portrait-card__body">
              <strong>${escapeHtml(style.name)}</strong>
              <span>${escapeHtml(style.application)}</span>
              <span class="portrait-card__tags">${escapeHtml(style.lens)} · ${escapeHtml(style.framingLabel)} · ${escapeHtml(lightingLabels[style.lightingGroup])}</span>
            </span>
          </button>`;
      })
      .join('');
  };

  const renderModelComparison = () => {
    if (!compareSelectA || !compareSelectB || !compareBoard) return;
    const entryA =
      modelComparisons.find((entry) => entry.id === compareSelectA.value) ?? modelComparisons[0];
    const entryB =
      modelComparisons.find((entry) => entry.id === compareSelectB.value) ?? modelComparisons[1];

    const renderEntryCard = (entry: (typeof modelComparisons)[number], slot: string) => {
      const total = fidelityCriteria.reduce((sum, item) => sum + entry.scores[item.id], 0);
      return `
        <article class="portrait-model-card">
          <div class="portrait-model-card__media">
            <img src="${entry.src}" alt="${escapeHtml(entry.alt)}" width="800" height="1000" loading="lazy" />
          </div>
          <div class="portrait-model-card__body">
            <p class="portrait-model-card__slot">${slot} · ${total}/${fidelityCriteria.length * 5} pts</p>
            <h4>${escapeHtml(entry.label)}</h4>
            <p class="portrait-model-card__pipeline">${escapeHtml(entry.pipeline)}</p>
            <p class="portrait-model-card__specs">${escapeHtml(entry.specs)}</p>
            <p>${escapeHtml(entry.summary)}</p>
          </div>
        </article>`;
    };

    const deltaRows = fidelityCriteria
      .map((criterion) => {
        const scoreA = entryA.scores[criterion.id];
        const scoreB = entryB.scores[criterion.id];
        return `
          <tr>
            <th scope="row">${escapeHtml(criterion.label)}</th>
            <td>${scoreA}/5</td>
            <td>${scoreB}/5</td>
          </tr>`;
      })
      .join('');

    compareBoard.innerHTML = `
      <div class="portrait-model-grid">
        ${renderEntryCard(entryA, 'Passagem A')}
        ${renderEntryCard(entryB, 'Passagem B')}
      </div>
      <div class="portrait-model-table-wrap">
        <table class="portrait-model-table">
          <caption>Comparação direta de fidelidade visual entre as duas passagens selecionadas</caption>
          <thead>
            <tr>
              <th scope="col">Critério</th>
              <th scope="col">${escapeHtml(entryA.label)}</th>
              <th scope="col">${escapeHtml(entryB.label)}</th>
            </tr>
          </thead>
          <tbody>${deltaRows}</tbody>
        </table>
      </div>`;
  };

  /* ============ Events ============ */
  beforeImg.src = baselinePortrait.src;
  beforeImg.alt = baselinePortrait.alt;

  rangeInput.addEventListener('input', () => {
    setCompare(Number(rangeInput.value));
  });

  presetButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = Number(btn.dataset.comparePreset);
      if (Number.isFinite(target)) setCompare(target);
    });
  });

  let dragging = false;
  const updateFromPointer = (clientX: number) => {
    const rect = stage.getBoundingClientRect();
    if (!rect.width) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setCompare(pct);
  };

  stage.addEventListener('pointerdown', (event) => {
    dragging = true;
    stage.setPointerCapture(event.pointerId);
    updateFromPointer(event.clientX);
  });

  stage.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    updateFromPointer(event.clientX);
  });

  const endDrag = (event: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    if (stage.hasPointerCapture(event.pointerId)) {
      stage.releasePointerCapture(event.pointerId);
    }
  };
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);

  gallery.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const card = event.target.closest<HTMLButtonElement>('[data-portrait-id]');
    if (!card) return;
    const chosen = portraitStyles.find((style) => style.id === card.dataset.portraitId);
    if (!chosen) return;
    activeStyle = chosen;
    renderSpecsAndFidelity();
    renderGallery();
  });

  for (const select of [lightingSelect, lensSelect, framingSelect]) {
    select?.addEventListener('change', renderGallery);
  }

  filterReset?.addEventListener('click', () => {
    if (lightingSelect) lightingSelect.value = 'all';
    if (lensSelect) lensSelect.value = 'all';
    if (framingSelect) framingSelect.value = 'all';
    renderGallery();
  });

  if (compareSelectA && compareSelectB) {
    const optionsHtml = modelComparisons
      .map((entry) => `<option value="${entry.id}">${escapeHtml(entry.label)}</option>`)
      .join('');
    compareSelectA.innerHTML = optionsHtml;
    compareSelectB.innerHTML = optionsHtml;
    compareSelectA.value = modelComparisons[0]?.id ?? '';
    compareSelectB.value = modelComparisons[1]?.id ?? '';
    compareSelectA.addEventListener('change', renderModelComparison);
    compareSelectB.addEventListener('change', renderModelComparison);
    renderModelComparison();
  }

  copyPromptBtn?.addEventListener('click', async () => {
    try {
      const payload = `${activeStyle.prompt}\n\nParâmetros: ${activeStyle.parameters}`;
      await navigator.clipboard.writeText(payload);
      if (!copyStatus) return;
      copyStatus.textContent = `Prompt de ${activeStyle.name} copiado.`;
      clearTimeout(copyTimer);
      copyTimer = window.setTimeout(() => {
        copyStatus.textContent = '';
      }, 2400);
    } catch {
      if (copyStatus) copyStatus.textContent = 'Não foi possível copiar automaticamente.';
    }
  });

  stage.classList.add('is-interactive');
  renderSpecsAndFidelity();
  renderGallery();
}
