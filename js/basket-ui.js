// @ts-check
import {
  MAX_QUANTITY,
  changeQuantity,
  emptyBasket,
  indexSizes,
  itemCount,
  itemsLabel,
  orderLines,
  quantityOf,
  totalPence,
} from './basket.js';
import {
  dateError,
  earliestDate,
  envioWeeks,
  isMethod,
  methodError,
  parseInputValue,
  toInputValue,
  weekError,
  weekOptionLabel,
} from './details.js';
import { formatPrice } from './money.js';
import { mustFind } from './order-ui.js';
import { ENVIO_CUTOFF_WEEKDAY, ENVIO_WEEK_COUNT, MIN_NOTICE_DAYS, WHATSAPP_NUMBER } from './products.js';
import { buildLink, buildMessage } from './whatsapp.js';

/** @typedef {import('./basket.js').Basket} Basket */
/** @typedef {import('./basket.js').SizeInfo} SizeInfo */
/** @typedef {import('./products.js').LiveProduct} LiveProduct */
/** @typedef {import('./details.js').Method} Method */
/** @typedef {import('./details.js').Receiving} Receiving */

/*
 * The one place the page changes when the basket does.
 *
 * Nothing here rebuilds elements that already exist. The buttons a person just pressed must stay in the page,
 * or keyboard and screen-reader users lose their place on every tap. Steppers, lines and cards are
 * updated in place, found by basket key; a line is created when its key first appears and removed when it empties.
 */

/** The current basket. basket.js never edits a basket, so this variable is replaced, never mutated */
let basket = emptyBasket();

/** @type {ReadonlyMap<string, SizeInfo>} */
let sizes = new Map();
/** Keys in menu order, so a new summary line lands in the right place */
let keyOrder = /** @type {string[]} */ ([]);

/** The catalogue row (size line with its stepper) for each key
 * @type {Map<string, Element>} */
const rows = new Map();
/** The keys that belong to each product card, to give the card its ring
 * @type {Map<Element, string[]>} */
const cardKeys = new Map();
/** The summary line for each key that is in the basket
 * @type {Map<string, HTMLElement>} */
const lineElements = new Map();

/** True while #resumo is on screen: the bottom bar would only repeat it */
let summaryOnScreen = false;

/** @type {ReturnType<typeof findElements>} */
let ui;

function findElements() {
  /**
   * @param {string} selector
   * @returns {HTMLElement}
   */
  const find = (selector) => mustFind(document, selector);
  return {
    products: find('#products'),
    linesList: find('#summary-lines'),
    lineTemplate: /** @type {HTMLTemplateElement} */ (find('#line-template')),
    summary: find('#resumo'),
    summaryTitle: find('#summary-title'),
    summaryCount: find('#summary-count'),
    summaryEmpty: find('.summary__empty'),
    summaryDetails: find('.summary__details'),
    summaryTotal: find('#summary-total'),
    bar: find('#basket-bar'),
    barLink: find('#bar-link'),
    barTotal: find('#bar-total'),
    barCount: find('#bar-count'),
    barUnit: find('#bar-unit'),
    status: find('#order-status'),
    send: find('#send'),
    sendHint: find('#send-hint'),
    sendFallback: find('#send-fallback'),
    sendFallbackLink: /** @type {HTMLAnchorElement} */ (find('#send-fallback-link')),
    radios: /** @type {HTMLInputElement[]} */ ([...document.querySelectorAll('input[name="recebimento"]')]),
    weekField: find('#semana-field'),
    weekSelect: /** @type {HTMLSelectElement} */ (find('#semana')),
    // The "Selecione uma semana" prompt, kept so the list can be rebuilt around it
    weekPrompt: /** @type {HTMLOptionElement} */ (find('#semana option[value=""]')),
    dateField: find('#data-field'),
    dateInput: /** @type {HTMLInputElement} */ (find('#data')),
  };
}

/**
 * Starts the order builder on the cards that renderCatalogue() already drew.
 * @param {ReadonlyArray<LiveProduct>} products   in the order the cards are shown
 */
export function startOrderBuilder(products) {
  ui = findElements();
  sizes = indexSizes(products);
  keyOrder = [...sizes.keys()];

  for (const row of ui.products.querySelectorAll('.size[data-key]')) {
    const key = /** @type {HTMLElement} */ (row).dataset.key ?? '';
    rows.set(key, row);
    const card = row.closest('.product');
    if (card) cardKeys.set(card, [...(cardKeys.get(card) ?? []), key]);
  }

  ui.products.addEventListener('click', handleStepperClick);
  ui.linesList.addEventListener('click', handleStepperClick);
  ui.barLink.addEventListener('click', showSummary);

  watchSummary();
  startDetailsForm();
  renderTotals();
}

/* ============================================
   Quantities
   ============================================ */

/** @param {Event} event */
function handleStepperClick(event) {
  const button = event.target instanceof Element ? event.target.closest('.stepper__button') : null;
  if (!(button instanceof HTMLElement)) return;
  // aria-disabled instead of disabled keeps focus on the button at 0 and at the limit, so ignore its clicks here
  if (button.getAttribute('aria-disabled') === 'true') return;

  const key = button.closest('[data-key]')?.getAttribute('data-key');
  if (!key || !sizes.has(key)) return;

  basket = changeQuantity(basket, key, button.dataset.action === 'plus' ? 1 : -1);
  hideFallback();
  renderKey(key);
  renderTotals();
  announce(key);
}

/**
 * Brings the stepper, card ring and summary line for one key up to date
 * @param {string} key
 */
function renderKey(key) {
  const quantity = quantityOf(basket, key);

  const row = rows.get(key);
  if (row) {
    const stepper = mustFind(row, '.stepper');
    setStepper(stepper, quantity);
    stepper.classList.toggle('stepper--active', quantity > 0);
    const card = row.closest('.product');
    const keys = card ? cardKeys.get(card) : undefined;
    if (card && keys) card.classList.toggle('product--selected', keys.some((k) => quantityOf(basket, k) > 0));
  }

  renderLine(key, quantity);
}

/**
 * @param {Element} stepper
 * @param {number} quantity
 */
function setStepper(stepper, quantity) {
  mustFind(stepper, '.stepper__value').textContent = String(quantity);
  mustFind(stepper, '[data-action="minus"]').setAttribute('aria-disabled', String(quantity === 0));
  mustFind(stepper, '[data-action="plus"]').setAttribute('aria-disabled', String(quantity >= MAX_QUANTITY));
}

/* ============================================
   Summary lines
   ============================================ */

/**
 * @param {string} key
 * @param {number} quantity
 */
function renderLine(key, quantity) {
  const existing = lineElements.get(key);
  if (quantity === 0) {
    if (existing) removeLine(key, existing);
    return;
  }

  const line = existing ?? createLine(key);
  setStepper(mustFind(line, '.stepper'), quantity);
  const size = sizes.get(key);
  if (size) mustFind(line, '.line__price').textContent = formatPrice(size.pence * quantity);
}

/**
 * @param {string} key
 * @returns {HTMLElement}
 */
function createLine(key) {
  const size = /** @type {SizeInfo} */ (sizes.get(key));
  const line = /** @type {HTMLElement} */ (mustFind(/** @type {DocumentFragment} */ (ui.lineTemplate.content.cloneNode(true)), '.line'));
  line.dataset.key = key;
  mustFind(line, '.line__name').textContent = size.name;
  mustFind(line, '.line__size').textContent = size.sizeLabel;
  mustFind(line, '[data-action="plus"]').setAttribute('aria-label', `Mais ${size.name}, ${size.sizeLabel}`);
  mustFind(line, '[data-action="minus"]').setAttribute('aria-label', `Menos ${size.name}, ${size.sizeLabel}`);

  // Menu order: go before the first later key that already has a line
  const laterLine = keyOrder
    .slice(keyOrder.indexOf(key) + 1)
    .map((later) => lineElements.get(later))
    .find(Boolean);
  ui.linesList.insertBefore(line, laterLine ?? null);
  lineElements.set(key, line);
  return line;
}

/**
 * Removes an emptied line. If the person was on one of its buttons, focus moves to the same button on the
 * next line, else the previous line, else the summary title. Otherwise focus would fall back to the page top.
 * @param {string} key
 * @param {HTMLElement} line
 */
function removeLine(key, line) {
  const active = document.activeElement;
  const hadFocus = active instanceof HTMLElement && line.contains(active);
  const action = active instanceof HTMLElement ? active.dataset.action : undefined;
  const neighbour = line.nextElementSibling ?? line.previousElementSibling;

  line.remove();
  lineElements.delete(key);

  if (!hadFocus) return;
  const sameButton = action ? neighbour?.querySelector(`[data-action="${action}"]`) : null;
  /** @type {HTMLElement} */ (sameButton ?? ui.summaryTitle).focus();
}

/* ============================================
   Totals, bar and announcements
   ============================================ */

function renderTotals() {
  const lines = orderLines(basket, sizes);
  const total = formatPrice(totalPence(lines));
  const count = itemCount(basket);
  const hasItems = count > 0;

  ui.summaryTotal.textContent = total;
  ui.barTotal.textContent = total;

  ui.summaryCount.textContent = itemsLabel(count);
  ui.summaryCount.hidden = !hasItems;
  ui.linesList.hidden = !hasItems;
  ui.summaryEmpty.hidden = hasItems;
  ui.summaryDetails.hidden = !hasItems;

  ui.barCount.textContent = String(count);
  ui.barUnit.textContent = count === 1 ? ' item' : ' itens';

  ui.send.setAttribute('aria-disabled', String(!hasItems));
  ui.sendHint.hidden = hasItems;
  // A hidden element can still be read as the button's description, so only point at the hint while it shows
  if (hasItems) ui.send.removeAttribute('aria-describedby');
  else ui.send.setAttribute('aria-describedby', ui.sendHint.id);

  renderBar();
}

/** The bar slides up once the basket has something, and steps aside while the summary itself is showing */
function renderBar() {
  ui.bar.classList.toggle('basket-bar--visible', itemCount(basket) > 0 && !summaryOnScreen);
}

/**
 * "Ver pedido": puts focus on the summary title and brings the summary into view.
 * The link's own jump to #resumo would take focus straight back off the title (the section itself can't hold
 * focus), so it is cancelled here. Its href stays for when JavaScript is off.
 * @param {MouseEvent} event
 */
function showSummary(event) {
  event.preventDefault();
  ui.summaryTitle.focus({ preventScroll: true });
  // Read at tap time, so a change in the phone's settings applies without a reload
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // scrollIntoView honours the page's scroll-padding-top, as the anchor jump did
  ui.summary.scrollIntoView({ behavior: reduceMotion ? 'instant' : 'smooth', block: 'start' });
}

function watchSummary() {
  if (!('IntersectionObserver' in window)) return;
  new IntersectionObserver((entries) => {
    summaryOnScreen = entries.some((entry) => entry.isIntersecting);
    renderBar();
  }).observe(ui.summary);
}

/**
 * Tells screen readers what the tap did. The status element is in index.html from the start.
 * @param {string} key
 */
function announce(key) {
  const size = /** @type {SizeInfo} */ (sizes.get(key));
  const quantity = quantityOf(basket, key);
  const what = `${size.name}, ${size.sizeLabel}: ${quantity} no pedido.`;
  const after =
    itemCount(basket) === 0
      ? 'Seu pedido está vazio.'
      : `Total estimado: ${formatPrice(totalPence(orderLines(basket, sizes)))}.`;
  ui.status.textContent = `${what} ${after}`;
}

/* ============================================
   How the order is received, and when
   ============================================ */

/**
 * One field that can be wrong: the controls that get aria-invalid, the element that shows the red outline
 * (a modifier class, since BEM has no tag or parent selectors), the error text, and the rule.
 * @typedef {object} Field
 * @property {HTMLElement[]} controls
 * @property {Element} marker
 * @property {string} markerClass
 * @property {HTMLElement} error
 * @property {HTMLElement} [hint]    a note that stays linked to the control while the error comes and goes
 * @property {() => boolean} applies   only the method, and the one field that goes with it, are checked
 * @property {() => string | undefined} check   the error message, or undefined when the field is fine
 */

/** @type {Field} */
let methodField;
/** @type {Field} */
let weekField;
/** @type {Field} */
let dateField;
/** In page order, so the first invalid one is the first a person meets
 * @type {Field[]} */
let fields = [];

function earliest() {
  return earliestDate(new Date(), MIN_NOTICE_DAYS);
}

function currentWeeks() {
  return envioWeeks(new Date(), ENVIO_CUTOFF_WEEKDAY, ENVIO_WEEK_COUNT);
}

/** @returns {Method | undefined} */
function chosenMethod() {
  const value = ui.radios.find((radio) => radio.checked)?.value ?? '';
  return isMethod(value) ? value : undefined;
}

function startDetailsForm() {
  // The picker greys out earlier days. Typing can still get past it, so dateError() checks too
  ui.dateInput.min = toInputValue(earliest());
  refreshWeeks();

  methodField = {
    controls: ui.radios,
    marker: mustFind(document, '.choice'),
    markerClass: 'choice--invalid',
    error: mustFind(document, '#recebimento-error'),
    applies: () => true,
    check: () => methodError(chosenMethod() ?? ''),
  };
  weekField = {
    controls: [ui.weekSelect],
    marker: ui.weekSelect,
    markerClass: 'select__input--invalid',
    error: mustFind(document, '#semana-error'),
    hint: mustFind(document, '#semana-hint'),
    applies: () => chosenMethod() === 'envio',
    check: () => weekError(ui.weekSelect.value, currentWeeks()),
  };
  dateField = {
    controls: [ui.dateInput],
    marker: ui.dateInput,
    markerClass: 'date-input--invalid',
    error: mustFind(document, '#data-error'),
    hint: mustFind(document, '#data-hint'),
    applies: () => chosenMethod() === 'local',
    check: () => dateError(ui.dateInput.value, earliest()),
  };
  fields = [methodField, weekField, dateField];

  // An error that is showing updates, or goes away, the moment the field changes
  for (const field of fields) {
    for (const control of field.controls) {
      control.addEventListener('input', () => recheck(field));
      control.addEventListener('change', () => recheck(field));
      // The method, the week and the date are part of the message too
      control.addEventListener('input', hideFallback);
      control.addEventListener('change', hideFallback);
    }
  }
  for (const radio of ui.radios) radio.addEventListener('change', handleMethodChange);

  // Some browsers bring a checked radio back on reload; show the field that goes with it
  showMethodFields();
  ui.send.addEventListener('click', handleSend);
}

/**
 * Fills "Semana desejada" with the weeks on offer today. Run on load and again before each check, so a page left
 * open past the cut-off moves on. The chosen week stays chosen while it is still offered.
 */
function refreshWeeks() {
  const weeks = currentWeeks();
  const values = weeks.map(toInputValue);
  const offered = [...ui.weekSelect.options].map((option) => option.value).filter(Boolean);
  // Same list as before: leave the select alone, so an open picker isn't rebuilt under the person's finger
  if (offered.join() === values.join()) return;

  const chosen = ui.weekSelect.value;
  const options = weeks.map((week) => new Option(weekOptionLabel(week), toInputValue(week)));
  ui.weekSelect.replaceChildren(ui.weekPrompt, ...options);
  ui.weekSelect.value = values.includes(chosen) ? chosen : '';
}

/** Shows only the field that goes with the chosen method. A field that goes away takes its error with it */
function showMethodFields() {
  ui.weekField.hidden = !weekField.applies();
  ui.dateField.hidden = !dateField.applies();
  for (const field of [weekField, dateField]) {
    if (!field.applies()) showResult(field, undefined);
  }
}

/** The radios changed: swap the field, bring it into view and say what appeared */
function handleMethodChange() {
  const method = chosenMethod();
  if (!method) return;
  showMethodFields();
  // Focus stays on the radio: moving it would break arrow-key moves between the options
  revealField(method === 'envio' ? weekField : dateField, { focus: false });
  ui.status.textContent =
    method === 'envio'
      ? 'Forma de recebimento: Envio. Escolha a semana desejada abaixo.'
      : 'Forma de recebimento: Retirada ou entrega local. Escolha a data preferida abaixo.';
}

/** @param {Field} field */
function recheck(field) {
  if (!field.error.hidden) showResult(field, field.check());
}

/**
 * @param {Field} field
 * @param {string | undefined} message
 */
function showResult(field, message) {
  const invalid = message !== undefined;
  field.error.hidden = !invalid;
  // The text has its own span, so setting it doesn't wipe the icon
  mustFind(field.error, '.field__error-text').textContent = message ?? '';
  field.marker.classList.toggle(field.markerClass, invalid);
  // The error first, so it is read before the note
  const describedBy = [invalid ? field.error.id : '', field.hint?.id ?? ''].filter(Boolean).join(' ');
  for (const control of field.controls) {
    if (invalid) control.setAttribute('aria-invalid', 'true');
    else control.removeAttribute('aria-invalid');
    if (describedBy) control.setAttribute('aria-describedby', describedBy);
    else control.removeAttribute('aria-describedby');
  }
}

/**
 * Brings the whole field, label and error, into view, and focuses it unless told not to.
 * Plain focus() scrolls the control only as far as the browser likes, and on short desktop screens that
 * can leave it under the sticky send button. preventScroll plus scrollIntoView honours the slip's scroll-padding.
 * @param {Field} field
 * @param {{ focus?: boolean }} [options]
 */
function revealField(field, { focus = true } = {}) {
  const control = field.controls[0];
  if (focus) control.focus({ preventScroll: true });
  (control.closest('.field') ?? control).scrollIntoView({ block: 'nearest' });
}

function handleSend() {
  // The button looks disabled and its hint says why; nothing to check yet
  if (itemCount(basket) === 0) return;

  ui.dateInput.min = toInputValue(earliest());
  refreshWeeks();

  /** @type {Field | undefined} */
  let firstInvalid;
  for (const field of fields) {
    const message = field.applies() ? field.check() : undefined;
    showResult(field, message);
    if (message && !firstInvalid) firstInvalid = field;
  }

  if (firstInvalid) {
    revealField(firstInvalid);
    return;
  }

  openWhatsApp();
}

/**
 * The method with its week or date, read from the page
 * @returns {Receiving | undefined}   undefined if anything is missing
 */
function chosenReceiving() {
  const method = chosenMethod();
  if (method === 'envio') {
    const week = parseInputValue(ui.weekSelect.value);
    return week ? { method, week } : undefined;
  }
  if (method === 'local') {
    const date = parseInputValue(ui.dateInput.value);
    return date ? { method, date } : undefined;
  }
  return undefined;
}

/**
 * Runs only after every field passed, so the method and its week or date are known to be valid.
 * The basket stays as it was: the order isn't placed until it is confirmed on WhatsApp.
 */
function openWhatsApp() {
  const receiving = chosenReceiving();
  if (!receiving) return;

  const message = buildMessage({ lines: orderLines(basket, sizes), receiving });
  const url = buildLink(WHATSAPP_NUMBER, message);
  // noopener keeps WhatsApp's page from reaching back into this one. It also makes window.open return null,
  // so a blocked tab can't be detected: the fallback link below is always offered instead
  window.open(url, '_blank', 'noopener');
  showFallback(url);
  // Says only that a tab was opened: the order isn't placed until it is confirmed on WhatsApp
  ui.status.textContent =
    'Abrimos o WhatsApp numa nova aba. Se não abriu, use o link Abrir o WhatsApp, abaixo do botão.';
}

/**
 * A link to the same order, for when the tab didn't open (popup blockers, in-app browsers like Instagram's)
 * @param {string} url
 */
function showFallback(url) {
  ui.sendFallbackLink.href = url;
  ui.sendFallback.hidden = false;
}

/** Called whenever the order changes, so the link never points at an old one */
function hideFallback() {
  ui.sendFallback.hidden = true;
}
