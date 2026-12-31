import { loadDraft, saveDraft, removeDraft } from '../lib/draft';
import { machineLabel, machines, tableModelLabel } from '../data/machines';
import { normalizeCount, parseCounts } from '../lib/bonus';
import { display, rateRange } from '../lib/display';
const form = document.querySelector<HTMLFormElement>('#calculator')!;
const picker = form.querySelector<HTMLDetailsElement>('.machine-picker')!;
const machine = form.querySelector<HTMLElement>('#machine')!;
const fields = Array.from(form.querySelectorAll<HTMLInputElement>('input[inputmode=numeric]'));
const [games, big, reg, startGames, grape] = fields;
const nonZero = (field: HTMLInputElement) => Number(field.value) > 0;
function counterValue(value: string) {
  return value.replace(/^0+(?=\d)/, '') || '0';
}
const current = [games, big, reg];
const includeGrape = form.querySelector<HTMLInputElement>('#with-grape')!;
const intervalFields = form.querySelector<HTMLElement>('#interval-fields')!;
const storageNotice = form.querySelector<HTMLElement>('#storage-notice')!;
const pageMachine = machine.dataset.machine!;
const dedicated = document.querySelector('.bench')?.getAttribute('data-dedicated') === 'true';
const counted = form.querySelector<HTMLElement>('#counted-games')!;
const bars = document.querySelectorAll<HTMLElement>('.odds .likelihood');
const desktopMean = document.querySelector<HTMLElement>('.mean strong')!;
const undo = form.querySelector<HTMLButtonElement>('#undo-count')!;
const undoLabel = undo.querySelector('span')!;
const resetButton = form.querySelector<HTMLButtonElement>('.reset')!;
const resetDialog = document.querySelector<HTMLDialogElement>('#reset-dialog')!;
const resetTitle = resetDialog.querySelector<HTMLElement>('#reset-title')!;
const resetDescription = resetDialog.querySelector<HTMLElement>('#reset-description')!;
const confirmButton = resetDialog.querySelector<HTMLButtonElement>('#reset-confirm')!;
const cancelButton = resetDialog.querySelector<HTMLButtonElement>('#reset-cancel')!;
const countStatus = form.querySelector<HTMLElement>('.count-status')!;
const counts = Array.from(form.querySelectorAll<HTMLButtonElement>('[data-count]'), (button) => {
  const field = form.querySelector<HTMLInputElement>('#' + button.dataset.count)!;
  return {
    button,
    field,
    step: Number(button.dataset.step),
    max: field === games || field === grape ? 99999 : 999,
  };
});
const countHistory: { field: HTMLInputElement; previous: string }[] = [];
function resetHistory() {
  countHistory.length = 0;
  countStatus.textContent = '';
  undo.hidden = true;
}
const error = form.querySelector<HTMLElement>('#warning')!;
function showError(target?: HTMLInputElement, message = '') {
  const previous = form.querySelector('[aria-invalid]') ?? undefined;
  if (previous !== target) {
    previous?.removeAttribute('aria-invalid');
    previous?.removeAttribute('aria-describedby');
    if (target) {
      target.setAttribute('aria-invalid', 'true');
      target.setAttribute('aria-describedby', error.id);
    }
  }
  const group = target?.closest('.counters, .start-row, .grape-row');
  if (group && group.nextElementSibling !== error) {
    error.textContent = '';
    group.after(error);
  }
  if (error.textContent !== message) error.textContent = message;
}
const output = document.querySelector<HTMLElement>('.output')!;
const stats = output.querySelector<HTMLElement>('.stats')!;
const note = form.querySelector<HTMLElement>('.restored-note')!;

const chosen = () => machines.find((m) => m.slug === machine.dataset.machine!)!;

const desktopRates = document.querySelectorAll<HTMLElement>('.comparison .measured-rate');
const desktopLevels = document.querySelectorAll<HTMLElement>('.comparison .level');
function update() {
  const withGrape = includeGrape.checked;
  const values = current.map((f) => f.value);
  const start = withGrape ? startGames.value : undefined;
  const lastCount = countHistory.at(-1);
  undo.hidden = !lastCount;
  if (lastCount)
    undoLabel.textContent =
      lastCount.field === games ? '100G戻す' : countLabel(lastCount.field) + 'を1回戻す';
  resetButton.disabled = !hasData();
  counts.forEach(({ button, field, max, step }) => {
    const value = field.value;
    button.disabled = field.disabled || !/^\d*$/.test(value) || Number(value) + step > max;
  });
  const parsed = parseCounts(withGrape ? [...values, grape.value] : values, start);
  const delta = Number(values[0]) - Number(start);
  counted.textContent =
    start !== undefined && nonZero(games) && /^\d{1,5}$/.test(values[0]) && delta >= 0
      ? delta.toLocaleString('ja-JP') + 'G分'
      : '';
  reg.enterKeyHint = withGrape ? 'next' : 'done';
  note.hidden = true;
  if ('error' in parsed) {
    renderEstimate();
    // 初期状態や全消去では警告しない。非表示のぶどう欄も判定から除く。
    if (fields.some((field) => !field.disabled && nonZero(field)))
      showError(fields[parsed.index], parsed.error);
    else showError();
    return;
  }
  showError();
  renderEstimate(display(chosen().odds, parsed.values, parsed.startGames));
}

function renderEstimate(result?: ReturnType<typeof display>) {
  output.dataset.ready = String(!!result);
  desktopMean.textContent = result?.mean ?? '—';
  bars.forEach((bar, i) => {
    const sector = result?.sectors[i];
    bar.querySelector('b')!.textContent = sector?.text ?? '—';
    bar.querySelector<HTMLElement>('.track span')!.style.width = sector?.text ?? '0%';
    bar.dataset.high = String(sector?.high ?? false);
  });
  stats.querySelector('.gauge strong')!.textContent = result?.mean ?? '—';
  stats.querySelector('.fill')!.setAttribute('stroke-dasharray', (result?.fill ?? 0) + ' 100');
  stats.querySelectorAll('.pie > g').forEach((group, i) => {
    const sector = result?.sectors[i];
    group.querySelector('path')!.setAttribute('d', sector?.d ?? '');
    const label = group.querySelector('.pie-label')!;
    label.setAttribute('visibility', sector?.showLabel ? 'visible' : 'hidden');
    label.querySelector('text:last-child')!.textContent = sector?.text ?? '—';
    if (sector) {
      label.setAttribute('transform', 'translate(' + sector.x + ' ' + sector.y + ')');
      label.setAttribute('data-compact', String(sector.compact));
    }
  });
  stats.querySelectorAll('.distribution li').forEach((li, i) => {
    const sector = result?.sectors[i];
    li.classList.toggle('high', sector?.high ?? false);
    li.querySelector('.percentage')!.textContent = sector?.text ?? '—';
  });
  stats.querySelectorAll('.rates tbody tr').forEach((row, i) => {
    const v = result?.rates[i];
    row.querySelector('.actual')!.textContent = v?.rate ?? '—';
    desktopRates[i].textContent = v?.rate ?? '—';
    for (const level of [row.querySelector<HTMLElement>('.level')!, desktopLevels[i]]) {
      const label = level.querySelector('span') ?? level;
      label.textContent = v?.label ?? '—';
      if (v) level.dataset.level = String(v.level);
      else delete level.dataset.level;
    }
  });
}
function syncMode() {
  intervalFields.hidden = !includeGrape.checked;
  startGames.disabled = grape.disabled = !includeGrape.checked;
}
function storageProblem(message: string) {
  storageNotice.textContent = message;
  storageNotice.hidden = false;
}
function inputChanged() {
  try {
    saveDraft({
      machine: machine.dataset.machine!,
      current: current.map((f) => f.value),
      startGames: startGames.value,
      grape: grape.value,
      withGrape: includeGrape.checked,
    });
    storageNotice.hidden = true;
  } catch {
    storageProblem('このブラウザでは入力を保存できません。再読み込みすると変更が失われます。');
  }
  update();
  document.dispatchEvent(new Event('estimate-input'));
}
function clearFields() {
  resetHistory();
  fields.forEach((f) => (f.value = '0'));
  document.dispatchEvent(new Event('estimate-reset'));
}
form.querySelectorAll<HTMLInputElement>('input[name=mode]').forEach(
  (radio) =>
    (radio.onchange = () => {
      resetHistory();
      syncMode();
      inputChanged();
    }),
);
function countLabel(field: HTMLInputElement) {
  return field === games ? '総ゲーム数' : field === big ? 'BB' : field === reg ? 'RB' : 'ぶどう';
}
function announceCount(field: HTMLInputElement) {
  countStatus.textContent = countLabel(field) + ' ' + field.value;
}
counts.forEach(({ button, field, max, step }) => {
  button.onclick = () => {
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    const value = field.value;
    if (field.disabled || !/^\d*$/.test(value) || Number(value) + step > max) return;
    countHistory.push({ field, previous: field.value });
    if (countHistory.length > 100) countHistory.shift();
    field.value = String(Number(value) + step);
    inputChanged();
    announceCount(field);
  };
});
undo.onclick = () => {
  const last = countHistory.pop();
  if (!last) return;
  last.field.value = last.previous;
  inputChanged();
  announceCount(last.field);
};
syncMode();
reg.enterKeyHint = 'done';
fields.forEach((f, i) => {
  f.onkeydown = (e) => {
    if (e.isComposing || e.key !== 'Enter') return;
    e.preventDefault();
    const nextField = fields.slice(i + 1).find((input) => !input.disabled && !input.closest('[hidden]'));
    if (nextField) nextField.focus();
    else f.blur();
  };
  let previous = f.value;
  f.onfocus = () => {
    previous = f.value;
    f.select();
  };
  f.addEventListener('beforeinput', (event) => {
    if (event.isComposing) return;
    previous = f.value;
    if (event.data && (!event.data.trim() || normalizeCount(event.data) === null)) event.preventDefault();
  });
  const input = () => {
    // WebKitではタップ後に選択が解除され、初期値の0の手前に入力されることがある。
    const cursor = f.selectionStart ?? f.value.length;
    const beforeZero = previous === '0' && cursor > 0 && f.value.slice(cursor) === '0';
    const normalized = normalizeCount(beforeZero ? f.value.slice(0, cursor) : f.value);
    if (normalized === null) {
      f.value = previous;
      return;
    }
    const value = counterValue(normalized);
    if (value !== f.value) {
      const before = f.value.slice(0, cursor).replace(/[^0-9０-９]/g, '').length;
      const pos = Math.max(0, before - (normalized.length - value.length));
      f.value = value;
      f.setSelectionRange(pos, pos);
    }
    if (value === '0' && document.activeElement === f) f.select();
    previous = value;
    resetHistory();
    inputChanged();
  };
  f.addEventListener('compositionend', input);
  f.oninput = (e) => {
    if (!(e as InputEvent).isComposing) input();
  };
});
// Tapping non-focusable content in mobile WebKit can leave the keyboard open.
document.addEventListener('pointerdown', (event) => {
  const active = document.activeElement;
  if (active instanceof HTMLInputElement && fields.includes(active) && !form.contains(event.target as Node)) {
    active.blur();
  }
});

function hasData() {
  return fields.some(nonZero);
}
function confirmClear(action: () => void, targetModel?: string) {
  if (!hasData()) {
    action();
    return;
  }
  resetTitle.textContent = targetModel ? '機種を変更しますか？' : '入力をリセットしますか？';
  const includesStart = [startGames, grape].some(nonZero);
  const lost = includesStart ? '現在の台データと打ち始めのゲーム数、ぶどう回数' : '現在の台データ';
  resetDescription.textContent = targetModel
    ? targetModel + 'に移動します。移動先で入力すると、このブラウザに保存した前回の入力が上書きされます。'
    : lost + 'を消去します。このブラウザに保存した入力も削除されます。';
  confirmButton.textContent = targetModel ? '変更する' : 'リセットする';
  confirmButton.onclick = () => {
    resetDialog.close();
    action();
  };
  resetDialog.showModal();
  cancelButton.focus({ preventScroll: true });
}
cancelButton.onclick = () => resetDialog.close();
form.onreset = (e) => {
  e.preventDefault();
  confirmClear(() => {
    try {
      removeDraft();
      storageNotice.hidden = true;
    } catch {
      storageProblem('保存した入力を削除できませんでした。ブラウザのサイトデータをご確認ください。');
    }
    clearFields();
    syncMode();
    update();
    games.focus();
  });
};
form.onsubmit = (e) => e.preventDefault();
picker.querySelectorAll<HTMLAnchorElement>('a[data-slug]').forEach((link) => {
  link.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    picker.open = false;
    machine.focus({ preventScroll: true });
    if (link.pathname === location.pathname) {
      e.preventDefault();
    } else if (link.dataset.slug !== machine.dataset.machine && hasData()) {
      e.preventDefault();
      confirmClear(() => location.assign(link.href), link.textContent!.trim());
    }
  });
});
document.addEventListener('click', (e) => {
  if (!picker.contains(e.target as Node)) picker.open = false;
});
picker.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && picker.open) {
    picker.open = false;
    machine.focus();
  }
});
picker.addEventListener('focusout', (e) => {
  if (e.relatedTarget && !picker.contains(e.relatedTarget as Node)) picker.open = false;
});
function updateReference() {
  const model = chosen();
  machine.querySelector('span')!.textContent = machineLabel(model);
  picker.querySelector('[aria-current]')?.removeAttribute('aria-current');
  picker.querySelector(`[data-slug="${model.slug}"]`)?.setAttribute('aria-current', 'true');
  document.querySelector('.reference-model')!.textContent = tableModelLabel(model);
  stats.querySelectorAll('.range').forEach((cell, i) => {
    cell.textContent = rateRange(model.odds, i);
  });
  document.querySelectorAll('.odds td:not(.likelihood)').forEach((cell, i) => {
    cell.textContent = '1/' + model.odds[Math.floor(i / 4)][i % 4].toFixed(i % 4 === 3 ? 2 : 1);
  });
}

function restoreInput() {
  let draft;
  try {
    draft = loadDraft(dedicated ? pageMachine : undefined);
  } catch {
    storageProblem('このブラウザでは前回の入力を読み込めません。');
    return;
  }
  if (!draft) return;
  const values = [...draft.current, draft.startGames, draft.grape].map((raw) =>
    counterValue(normalizeCount(raw) ?? ''),
  );
  if (values.every((value) => value === '0')) return;
  machine.dataset.machine = draft.machine;
  if (!dedicated) updateReference();
  fields.forEach((field, i) => (field.value = values[i]));
  // 旧版で空欄だったぶどうは未計測。復元だけで0回の観測に変えない。
  const withGrape =
    draft.withGrape && (draft.grape !== '' || Number(games.value) <= Number(startGames.value));
  form.querySelector<HTMLInputElement>('#bonus-only')!.checked = !withGrape;
  includeGrape.checked = withGrape;
  syncMode();
  // Restoring is neither a new calculation event nor another write.
  update();
  note.hidden = false;
}
restoreInput();
