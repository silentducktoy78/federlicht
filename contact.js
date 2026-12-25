// Federlicht – Kontakt: Bugs melden, Wünsche, Impressum und Kaffee ausgeben.
// Adressen und Links stehen in config.js. Verschickt wird nichts von selbst: es öffnet sich eine vorbereitete E-Mail.
import { t } from './i18n.js';
import { h, icon, toast } from './ui.js';

const cfg = window.FEDERLICHT_CONFIG || {};

function mailButton(label, subject, body) {
  const href = `mailto:${cfg.contactMail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`;
  // Ohne eingerichtetes Mailprogramm passiert beim Klick nichts, deshalb die Adresse zusätzlich zeigen
  return h('a', { class: 'btn', href, onclick: () => toast(t('mailHint').replace('{m}', cfg.contactMail), 9000) }, label);
}
export const bugButton = () => mailButton(t('bugReport'), t('bugSubject'), t('bugBody').replace('{b}', navigator.userAgent));
const wishButton = () => mailButton(t('wishContact'), t('wishSubject'), '');

// Kleiner Knopf in der Ecke des Pausenscreens; Kaffee, Bugs und Kontakt erscheinen erst nach einem Klick.
let panel = null, corner = null;
export function cornerMenu() {
  panel = h('div', { class: 'pz-panel', id: 'pzPanel', role: 'group', 'aria-label': t('cornerMenu'), hidden: true },
    h('button', { class: 'pz-x', title: t('close'), 'aria-label': t('close'), html: icon('close'), onclick: closeCorner }), coffeeBox(),
    h('div', { class: 'pz-contact' }, bugButton(), wishButton()));
  corner = h('button', { class: 'pz-corner', 'aria-expanded': 'false', 'aria-controls': 'pzPanel', onclick: () => { if (!closeCorner()) openCorner(); } }, t('cornerMenu'));
  return [corner, panel];
}
export function openCorner() { panel.hidden = false; corner.setAttribute('aria-expanded', 'true'); }
// Klappt das Fenster zu; true, wenn es offen war
export function closeCorner() {
  if (!panel || panel.hidden) return false;
  if (panel.contains(document.activeElement)) corner.focus({ preventScroll: true });
  panel.hidden = true; corner.setAttribute('aria-expanded', 'false');
  return true;
}

// QR-Code fürs Handy, dazu derselbe Link als Knopf: den eigenen Bildschirm kann man nicht scannen
const coffeeBox = () => h('div', { class: 'pz-coffee' }, h('p', { class: 'pz-ask' }, t('coffeeAsk')),
  h('img', { src: 'img/paypal-qr.png', width: 500, height: 500, alt: t('coffeeQr') }),
  ...fees('PayPal', h('a', { class: 'btn', href: cfg.coffeeUrl, target: '_blank', rel: 'noopener noreferrer' }, t('coffeePay')), t('feesPaypal'),
    [['PayPal', 'https://www.paypal.com/de/business/paypal-business-fees']]),
  ...fees('Wero', h('span', { class: 'pz-wero' }, t('weroSoon')), t('feesWero'),
    [['Volksbanken', 'https://www.vr.de/privatkunden/produkte/konten-karten/banking-app/wero.html'],
      ['GIGA', 'https://www.giga.de/tech/wero-kosten-gebuehren-und-unterschiede-bei-wero-pro--01K4CW94WGWJX7CFAAFV4XHGQB']]));

// Zeile mit „Gebühren“, die Erklärung klappt darunter auf. Die Sätze stehen in i18n.js, bei Änderungen auch das Stand-Datum anpassen.
function fees(name, what, text, sources) {
  const links = sources.flatMap(([label, href], i) => [i ? ', ' : ' ', h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, label)]);
  const box = h('div', { class: 'pz-fees', hidden: true }, h('p', {}, text), h('p', { class: 'pz-src' }, t('feesAsOf'), ...links));
  const btn = h('button', { class: 'pz-fee', 'aria-expanded': 'false', 'aria-label': `${t('fees')} ${name}`, onclick: () => { box.hidden = !box.hidden; btn.setAttribute('aria-expanded', !box.hidden); } }, t('fees'));
  return [h('div', { class: 'pz-pay' }, what, btn), box];
}

export const legalLinks = () => {
  const link = (label, href) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, label);
  return [link(t('imprint'), cfg.imprintUrl), link(t('privacy'), t('privacyUrl'))];
};
