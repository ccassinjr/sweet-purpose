// @ts-check

/**
 * Everything about how the order is received and when: the method, the Envio week list, the preferred date.
 * Pure functions: the page passes in today's date, so tests can use any day.
 * Dates are built from local parts: toISOString() is UTC and can be a day off.
 */

/**
 * The radio values in index.html
 * @typedef {'envio' | 'local'} Method
 */

/**
 * What the customer chose, with the one date that goes with it. Envio carries the Monday of the chosen week.
 * @typedef {{ method: 'envio', week: Date } | { method: 'local', date: Date }} Receiving
 */

/**
 * @param {string} value
 * @returns {value is Method}
 */
export function isMethod(value) {
  return value === 'envio' || value === 'local';
}

/**
 * @param {Date} today
 * @param {number} noticeDays
 * @returns {Date}   midnight, local time
 */
export function earliestDate(today, noticeDays) {
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() + noticeDays);
}

/**
 * The yyyy-mm-dd text a date input uses for its value and min. The week list's option values use it too.
 * @param {Date} date
 * @returns {string}
 */
export function toInputValue(date) {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * @param {string} value   what a date input holds
 * @returns {Date | null}  null for empty, half-typed or impossible dates
 */
export function parseInputValue(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);
  // 31 February rolls over into March; refuse it instead of quietly moving the day
  const rolledOver = date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day;
  return rolledOver ? null : date;
}

const longDate = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
const dayAndMonth = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long' });

/**
 * @param {Date} date
 * @returns {string}   'sexta-feira, 9 de outubro'
 */
export function formatLongDate(date) {
  return longDate.format(date);
}

/* ============================================
   Envio weeks
   ============================================ */

/**
 * Days since the start of the week. Weeks start on Monday, while getDay() counts from Sunday.
 * @param {number} weekday   0 Sunday to 6 Saturday, as getDay() returns it
 * @returns {number}         0 Monday to 6 Sunday
 */
function daysSinceMonday(weekday) {
  return (weekday + 6) % 7;
}

/**
 * The Monday of the first week an Envio order can go out. Before the cut-off weekday it is this week's Monday;
 * from the cut-off on (Sunday included, the last day of the week) it is next week's.
 * @param {Date} today
 * @param {number} cutoffWeekday   0 Sunday to 6 Saturday
 * @returns {Date}   midnight, local time
 */
export function firstEnvioWeek(today, cutoffWeekday) {
  const sinceMonday = daysSinceMonday(today.getDay());
  const thisMonday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - sinceMonday);
  const pastCutoff = sinceMonday >= daysSinceMonday(cutoffWeekday);
  return pastCutoff ? addDays(thisMonday, 7) : thisMonday;
}

/**
 * The Mondays the "Semana desejada" list offers, in order
 * @param {Date} today
 * @param {number} cutoffWeekday
 * @param {number} count
 * @returns {Date[]}
 */
export function envioWeeks(today, cutoffWeekday, count) {
  const first = firstEnvioWeek(today, cutoffWeekday);
  return Array.from({ length: count }, (_, index) => addDays(first, 7 * index));
}

/**
 * @param {Date} date
 * @param {number} days
 * @returns {Date}
 */
function addDays(date, days) {
  // Built from parts, so the clocks changing never moves it off midnight
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/**
 * The week as the message names it: 'semana de 21 de dezembro'
 * @param {Date} monday
 * @returns {string}
 */
export function formatWeek(monday) {
  return `semana de ${dayAndMonth.format(monday)}`;
}

/**
 * The week as the list shows it: 'Semana de 21/12'. Short, because at 320px the closed select cut the long form
 * to "Semana de 21 de dezem". Day and month are zero-padded, so every option is the same length.
 * @param {Date} monday
 * @returns {string}
 */
export function weekOptionLabel(monday) {
  const day = String(monday.getDate()).padStart(2, '0');
  const month = String(monday.getMonth() + 1).padStart(2, '0');
  return `Semana de ${day}/${month}`;
}

/* ============================================
   Validation: each returns the error message, or undefined when the field is fine
   ============================================ */

/**
 * @param {string} method   the checked radio's value, or '' when none is checked
 * @returns {string | undefined}
 */
export function methodError(method) {
  return isMethod(method) ? undefined : 'Escolha como gostaria de receber.';
}

/**
 * The list only offers valid weeks, but it is checked against the current list anyway: a page left open past
 * the cut-off would otherwise still send a week that has gone.
 * @param {string} weekValue           the select's value, '' for the prompt option
 * @param {ReadonlyArray<Date>} weeks  what envioWeeks() offers today
 * @returns {string | undefined}
 */
export function weekError(weekValue, weeks) {
  return weeks.some((week) => toInputValue(week) === weekValue) ? undefined : 'Escolha uma semana.';
}

/**
 * The date input's min only limits the picker, and people can still type an earlier date, so check it here too.
 * @param {string} dateValue
 * @param {Date} earliest
 * @returns {string | undefined}
 */
export function dateError(dateValue, earliest) {
  if (dateValue === '') return 'Escolha uma data.';
  const date = parseInputValue(dateValue);
  if (!date || date < earliest) return `Escolha uma data a partir de ${formatLongDate(earliest)}.`;
  return undefined;
}
