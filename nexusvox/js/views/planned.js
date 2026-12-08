// Pages that are planned but not built yet. Each says what works today instead.
import { h, icon } from '../ui.js';

const TODAY = {
  cut: [{ key: 'planned.cut.today', action: 'studio' }],
  dub: [{ key: 'planned.dub.today', action: 'transcribe' }],
  docs: [{ key: 'planned.docs.today', action: 'transcribe' }],
  sheets: [],
  slides: [{ key: 'planned.slides.today', action: 'studio' }],
};

export function create(ctx, id) {
  const steps = ['1', '2', '3'].map((n) => h('li', { i18n: `planned.${id}.plan${n}` }));
  const today = (TODAY[id] || []).map((item) => h('div', { class: 'verdict', dataset: { state: 'ok' } },
    h('div', { class: 'verdict-body stack-sm' },
      h('span', { i18n: item.key }),
      h('div', null, item.action === 'studio'
        ? h('button', { type: 'button', class: 'btn btn-sm', onclick: () => ctx.openStudio('create') }, icon('film', 16), h('span', { i18n: 'planned.openStudio' }))
        : h('a', { class: 'btn btn-sm', href: `#/${item.action}` }, icon(item.action, 16), h('span', { i18n: `nav.${item.action}` }))))));
  return {
    el: h('div', { class: 'planned' },
      h('header', { class: 'page-head' }, h('div', null,
        h('h1', { class: 'page-title', tabindex: '-1', i18n: `planned.${id}.title` }),
        h('p', { class: 'page-lede', i18n: `planned.${id}.lede` }))),
      h('div', { class: 'stack' },
        h('section', { class: 'panel panel-pad stack' },
          h('div', { class: 'cluster' }, h('span', { class: 'badge badge-planned', i18n: 'nav.planned' })),
          h('h2', { class: 'panel-title', i18n: 'planned.whatsPlanned' }),
          h('ol', { class: 'planned-steps' }, steps),
          h('p', { class: 'help', i18n: `planned.${id}.why` })),
        today.length ? h('section', { class: 'panel panel-pad stack' }, h('h2', { class: 'panel-title', i18n: 'planned.today' }), ...today) : null)),
  };
}
