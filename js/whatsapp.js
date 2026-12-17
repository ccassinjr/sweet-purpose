// @ts-check
import { totalPence } from './basket.js';
import { formatLongDate, formatWeek } from './details.js';
import { formatPrice } from './money.js';

/** @typedef {import('./basket.js').OrderLine} OrderLine */
/** @typedef {import('./details.js').Method} Method */
/** @typedef {import('./details.js').Receiving} Receiving */

/**
 * The message and the wa.me link. Pure functions: the page passes in what the customer chose.
 * The wording is waiting on the client's sign-off, so every sentence lives in this file and nowhere else.
 * Formatting is WhatsApp's: "- " at the start of a line shows as a bullet, *text* shows in bold.
 */

/** The method as the message names it, the same words as the radio labels in index.html
 * @type {Record<Method, string>} */
const METHOD_NAMES = {
  envio: 'Envio',
  local: 'Retirada ou entrega local',
};

/**
 * The line that says when: a week for Envio, a day for Retirada ou entrega local
 * @param {Receiving} receiving
 * @returns {string}   '*Semana desejada:* semana de 21 de dezembro' or '*Data preferida:* segunda-feira, 19 de outubro'
 */
export function whenLine(receiving) {
  return receiving.method === 'envio'
    ? `*Semana desejada:* ${formatWeek(receiving.week)}`
    : `*Data preferida:* ${formatLongDate(receiving.date)}`;
}

/**
 * @param {object} order
 * @param {ReadonlyArray<OrderLine>} order.lines
 * @param {Receiving} order.receiving
 * @returns {string}
 */
export function buildMessage({ lines, receiving }) {
  const items = lines.map((line) => `- ${line.quantity}x ${line.name} (${line.sizeLabel}): ${formatPrice(line.linePence)}`);

  return [
    'Olá, Sweet Purpose! Gostaria de fazer um pedido:',
    '',
    ...items,
    '',
    // Both methods can cost extra (postage, or local delivery), so the reminder is always there
    `*Total estimado:* ${formatPrice(totalPence(lines))} (entrega não inclusa)`,
    `*Forma de recebimento:* ${METHOD_NAMES[receiving.method]}`,
    whenLine(receiving),
    '',
    // Written so it fits any customer: no "obrigado" or "obrigada"
    'Aguardo a confirmação do pedido, do valor da entrega (se aplicável) e das instruções para pagamento.',
    '',
    'Agradeço desde já!',
  ].join('\n');
}

/**
 * @param {string} number    international format without a plus sign, like WHATSAPP_NUMBER
 * @param {string} message
 * @returns {string}
 */
export function buildLink(number, message) {
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}
