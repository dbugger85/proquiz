// "Report this quiz" on a short link's pages (/q/<CODE> and /p/<CODE>; docs/dev/safety-plan.md): one line with the
// rule, a quiet button, and under it a small form that opens in the page (never a browser dialog): what is wrong,
// Send, Cancel. The website counts a report once per sender, and hides a quiz that enough people have reported
// until the owner has looked at it.
import { t } from './i18n.js';
import { h } from './ui.js';
import { sendReport } from './shortshare.js';

export const REASONS = ['explicit', 'illegal', 'other'];
const LABEL = { explicit: 'reportExplicit', illegal: 'reportIllegal', other: 'reportOther' };

// What the form shows, kept here because the pages redraw their card: { code, step, reason }, step being 'closed',
// 'open', 'sending', 'sent' or 'failed'.
let state = { code: null, step: 'closed', reason: null };

// The line and the form for the quiz behind `code`. `redraw` draws the page's card again (and with it, this).
export function reportBox(code, redraw) {
  if (state.code !== code) state = { code, step: 'closed', reason: null };
  const set = (change) => {
    state = { ...state, ...change };
    redraw();
    document.querySelector('.report-box [data-focus]')?.focus({ preventScroll: true });
  };
  const send = async () => {
    const { reason } = state;
    if (!reason || state.step === 'sending') return;
    set({ step: 'sending' });
    try {
      await sendReport(code, reason);
      if (state.code === code) set({ step: 'sent' });
    } catch {
      if (state.code === code) set({ step: 'failed' });
    }
  };
  const { step } = state;
  const rules = h('p', { class: 'small report-rules' }, t('shareRules'));
  if (step === 'sent') return h('div', { class: 'report-box' }, h('p', { class: 'small report-sent', role: 'status', tabindex: '-1', 'data-focus': '' }, t('reportSent')));
  if (step === 'closed') return h('div', { class: 'report-box' }, rules, h('button', { class: 'btn btn-quiet btn-small report-open', type: 'button', 'data-focus': '', onclick: () => set({ step: 'open' }) }, t('reportBtn')));
  const busy = step === 'sending';
  const sendBtn = h('button', { class: 'btn btn-small report-send', type: 'button', disabled: busy || !state.reason, onclick: send }, t('reportSend'));
  // Choosing a reason only lights the Send button: nothing is redrawn, so the arrow keys keep their place.
  const choose = (reason) => {
    state = { ...state, reason };
    sendBtn.disabled = false;
  };
  return h(
    'div',
    { class: 'report-box open' },
    rules,
    h(
      'fieldset',
      { class: 'report-why' },
      h('legend', {}, t('reportWhy')),
      h(
        'div',
        { class: 'pills report-pills' },
        REASONS.map((reason) => h('label', {}, h('input', { type: 'radio', name: 'report-reason', value: reason, checked: state.reason === reason, disabled: busy, ...(reason === (state.reason ?? REASONS[0]) && { 'data-focus': '' }), onchange: () => choose(reason) }), h('span', {}, t(LABEL[reason])))),
      ),
    ),
    step === 'failed' ? h('p', { class: 'error report-failed', role: 'alert' }, t('reportFailed')) : null,
    h(
      'div',
      { class: 'report-actions' },
      sendBtn,
      h('button', { class: 'btn btn-quiet btn-small report-cancel', type: 'button', disabled: busy, onclick: () => set({ step: 'closed', reason: null }) }, t('dlgCancel')),
    ),
  );
}
