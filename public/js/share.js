// Sharing from the browser: the phone's own share sheet where there is one, a WhatsApp link, and Copy link.
// Used by the editor (a quiz as a link or a file), the host page (the join link) and the quiz page.
//
// Browsers only allow navigator.share straight from a tap. Anything slow (packing a quiz, building a file) must be
// done before the tap, so the button's click handler can call share() at once.

import { h } from './ui.js';
import { t } from './i18n.js';

// Can this browser open its share sheet for `data` ({ text?, url?, title?, files? })? Files are asked about
// specifically, since many browsers share text but not files (or not every kind of file).
export function canShare(data = {}) {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
  if (!data.files?.length) return true;
  try {
    return Boolean(navigator.canShare?.({ files: data.files }));
  } catch {
    return false;
  }
}

// Opens the share sheet: 'shared', 'cancelled' (the user closed it; say nothing) or 'failed'.
export async function share(data) {
  if (!canShare(data)) return 'failed';
  try {
    await navigator.share(data);
    return 'shared';
  } catch (err) {
    return err?.name === 'AbortError' ? 'cancelled' : 'failed';
  }
}

// Puts `text` on the clipboard: true when it worked. Without the clipboard API (or without permission) it falls
// back to a hidden text field and the old copy command.
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // below
  }
  const field = h('textarea', { readonly: true, 'aria-hidden': 'true', style: 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0' });
  field.value = text;
  // Inside an open <dialog> the field must sit in it, or it can't be selected.
  const home = document.querySelector('dialog[open]') ?? document.body;
  const before = document.activeElement;
  home.append(field);
  let ok = false;
  try {
    field.select();
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  field.remove();
  before?.focus?.();
  return ok;
}

// A link that opens WhatsApp with `text` ready to send. A plain link the user taps: the page loads nothing itself.
export const whatsappUrl = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`;

// The words and the link as one message (one bubble in a chat, the link tappable). A text that already has the
// link in it is left as it is.
export const shareMessage = (text, url) => (!url ? (text ?? '') : !text ? url : text.includes(url) ? text : `${text} ${url}`);

// The row of buttons used everywhere something is shared: Share (only where the browser has a share sheet),
// WhatsApp, and Copy link (which shows "Copied" for two seconds). `text` is the friendly words, `url` the link;
// Share and WhatsApp send both as one message, Copy link copies only the link. `onCopied(ok)` is called after a copy.
// `shareLabel` and `copyLabel` give the buttons other words ("Share TV link"), and `whatsapp: false` leaves that
// button out (the host lobby's smaller TV row); `native: false` leaves Share out, for a row that is Copy link only.
export function shareRow({ text = '', url = '', title, onCopied, shareLabel = t('shareShare'), copyLabel = t('shareCopy'), whatsapp = true, native = true } = {}) {
  const message = shareMessage(text, url);
  const copy = h('button', { class: 'btn share-copy', type: 'button' }, copyLabel);
  let timer;
  copy.addEventListener('click', async () => {
    const ok = await copyText(url || message);
    copy.textContent = t(ok ? 'shareCopied' : 'shareCopyFailed');
    clearTimeout(timer);
    timer = setTimeout(() => (copy.textContent = copyLabel), 2000);
    onCopied?.(ok);
  });
  return h(
    'div',
    { class: 'share-row' },
    native && canShare() ? h('button', { class: 'btn btn-primary share-native', type: 'button', onclick: () => share({ ...(title && { title }), text: message }) }, shareLabel) : null,
    whatsapp ? h('a', { class: 'btn share-whatsapp', href: whatsappUrl(message), target: '_blank', rel: 'noopener' }, 'WhatsApp') : null,
    copy,
  );
}
