// Otto the otter: event notices and the first-year tutorial.
import type { Notice } from '../sim/state';

export const OTTER_SVG = `
<svg class="otter" viewBox="0 0 84 92" xmlns="http://www.w3.org/2000/svg">
  <g stroke="#4a4060" stroke-width="3" stroke-linejoin="round">
    <ellipse cx="42" cy="78" rx="26" ry="14" fill="#c9a27e"/>
    <circle cx="20" cy="38" r="7" fill="#b88c66"/>
    <circle cx="64" cy="38" r="7" fill="#b88c66"/>
    <ellipse cx="42" cy="52" rx="24" ry="22" fill="#c9a27e"/>
    <ellipse cx="42" cy="61" rx="13" ry="9" fill="#f3dfc6"/>
    <path d="M17 36 Q42 4 67 36 Z" fill="#ffd04d"/>
    <rect x="13" y="33" width="58" height="7" rx="3.5" fill="#ffd04d"/>
    <rect x="37" y="15" width="10" height="8" rx="3" fill="#fff1b8"/>
  </g>
  <circle cx="33" cy="50" r="3.2" fill="#4a4060"/>
  <circle cx="51" cy="50" r="3.2" fill="#4a4060"/>
  <ellipse cx="42" cy="57" rx="4" ry="3" fill="#4a4060"/>
  <path d="M38 63 Q42 67 46 63" stroke="#4a4060" stroke-width="2.5" fill="none" stroke-linecap="round"/>
  <circle cx="27" cy="58" r="3" fill="#ff9fb0" opacity="0.6"/>
  <circle cx="57" cy="58" r="3" fill="#ff9fb0" opacity="0.6"/>
  <g stroke="#4a4060" stroke-width="1.5"><line x1="22" y1="60" x2="12" y2="58"/><line x1="22" y1="63" x2="12" y2="64"/><line x1="62" y1="60" x2="72" y2="58"/><line x1="62" y1="63" x2="72" y2="64"/></g>
</svg>`;

export interface TutorialStep {
  text: string;
  /** CSS selector to highlight */
  target?: string;
  /** what completes the step */
  until: 'next' | 'build' | 'price' | 'outlook' | 'warning';
}

export const TUTORIAL: TutorialStep[] = [
  {
    text: "Hello! I'm Otto, your advisor. The strip along the bottom is our main instrument: what each kind of plant made over the last two days, demand as the dark line, and the forecast for tomorrow. Red marks mean someone went without.",
    target: '#stripwrap',
    until: 'next',
  },
  {
    text: "Demand grows every year, so let's build something. Click a site on the map, like Sunny Flats, and pick a plant from its build menu. Gas is quick and cheap to build; solar is cheap to run.",
    target: '#mapwrap',
    until: 'build',
  },
  {
    text: 'Building costs money. The price we charge is our main lever. Nudge it up or down with the arrows in the top bar. Charging above the fair price costs approval every season; below it earns approval back slowly.',
    target: '.price',
    until: 'price',
  },
  {
    text: "Now open the Outlook tab. It shows next year's forecast peaks against our dependable capacity. Wind and sun only count for a little there, and imports for half. Keep that margin above zero!",
    target: '[data-tab=outlook]',
    until: 'outlook',
  },
  {
    text: "Last thing: I'll warn you when the forecast shows trouble coming: cold snaps, storms, gas scares. Run the clock (the speed buttons up top) and I'll tell you when the first warning arrives.",
    target: '.speed',
    until: 'warning',
  },
  {
    text: "That's the first warning. Check the Outlook and the strip, fill storage, and line up backup. That's the whole job, really. Good luck, and keep the kettles on!",
    until: 'next',
  },
];

export function noticeHtml(n: Notice, when: string): string {
  return `<div class="notice ${n.kind}"><div class="when">${when}</div>${escapeHtml(n.text)}</div>`;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}
