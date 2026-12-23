/**
 * A phrase for the time of day. A port of the `compliments` module that ships
 * with MagicMirror²: lists for the morning, the afternoon, the evening and
 * any time, and the phrase changes every `changeMs`.
 */
import { defineWidget, t, type BaseContext, type Localized } from '@kiosko/sdk';
import { clamp } from './util.ts';

export interface Phrases {
  morning: string[];
  afternoon: string[];
  evening: string[];
  anytime: string[];
}

/** Used while the user hasn't written any list of their own. */
export const BUILTIN_PHRASES: Record<'en' | 'es' | 'zh-Hant' | 'zh-Hans' | 'de', Phrases> = {
  en: {
    morning: ['Good morning.', 'Coffee first, commits later.', 'Today the tests pass on the first try.'],
    afternoon: ['A good afternoon to close a few issues.', 'Take a break, then carry on.'],
    evening: ['Time to commit and switch off.', 'Whatever is not done can wait until tomorrow.'],
    anytime: ['Breathe.', 'Drink some water.', 'One thing at a time.'],
  },
  es: {
    morning: ['Buenos días.', 'Café primero, commits después.', 'Hoy los tests pasan a la primera.'],
    afternoon: ['Buena tarde para cerrar issues.', 'Un descanso y sigues.'],
    evening: ['Hora de commitear y desconectar.', 'Lo que no esté hecho, mañana.'],
    anytime: ['Respira.', 'Bebe agua.', 'Una cosa cada vez.'],
  },
  'zh-Hant': {
    morning: ['早安。', '先喝咖啡，再寫程式。', '今天的測試一次就過。'],
    afternoon: ['下午好，適合關掉幾個問題。', '休息一下，再繼續。'],
    evening: ['該提交、該下班了。', '沒做完的，明天再說。'],
    anytime: ['深呼吸。', '喝點水。', '一次做一件事。'],
  },
  'zh-Hans': {
    morning: ['早上好。', '先喝咖啡，再写代码。', '今天的测试一次就过。'],
    afternoon: ['下午好，适合关掉几个议题。', '休息一下，再继续。'],
    evening: ['该提交、该下班了。', '没做完的，明天再说。'],
    anytime: ['深呼吸。', '喝点水。', '一次做一件事。'],
  },
  de: {
    morning: ['Guten Morgen.', 'Erst Kaffee, dann Commits.', 'Heute laufen die Tests beim ersten Mal durch.'],
    afternoon: ['Ein guter Nachmittag, um ein paar Issues zu schließen.', 'Kurz Pause, dann weiter.'],
    evening: ['Zeit zum Committen und Abschalten.', 'Was nicht fertig ist, kann bis morgen warten.'],
    anytime: ['Durchatmen.', 'Trink etwas Wasser.', 'Eins nach dem anderen.'],
  },
};

/** The user's lists, or the built-in ones in their language (English for any other) when they wrote none. */
export function phrasesFor(p: Phrases, pickLanguage: BaseContext['pickLanguage']): Phrases {
  const own = p.morning.length + p.afternoon.length + p.evening.length + p.anytime.length > 0;
  return own ? p : BUILTIN_PHRASES[pickLanguage(Object.keys(BUILTIN_PHRASES)) as keyof typeof BUILTIN_PHRASES] ?? BUILTIN_PHRASES.en;
}

/** The phrases for this hour: morning from 3 to 12, afternoon from 12 to 17, evening the rest. */
export function poolFor(p: Phrases, hour: number): string[] {
  const slot = hour >= 3 && hour < 12 ? p.morning : hour >= 12 && hour < 17 ? p.afternoon : p.evening;
  return [...slot, ...p.anytime].filter((s) => s.trim());
}

/** The phrase of this moment: stable for `changeMs`, the same on every repaint. */
export function pick(p: Phrases, now: number, changeMs: number): string | null {
  const pool = poolFor(p, new Date(now).getHours());
  if (!pool.length) return null;
  return pool[Math.floor(now / Math.max(60_000, changeMs)) % pool.length]!;
}

/** The largest letter size when the user sets none. */
const DEFAULT_MAX = 56;

const listField = (label: Localized) =>
  t.list(t.string({ placeholder: '…' }), { label, help: { en: 'Leave every list empty to use the built-in phrases, in your language.', es: 'Con todas las listas vacías salen las frases de serie, en tu idioma.', 'zh-Hant': '所有清單都留空，就會使用內建的語句（以你的語言顯示）。', 'zh-Hans': '所有列表都留空，就会使用内置的语句（以你的语言显示）。', de: 'Lass alle Listen leer, um die eingebauten Sprüche in deiner Sprache zu nutzen.' } });

export const compliments = defineWidget({
  id: 'compliments',
  name: { en: 'Compliments', es: 'Frases', 'zh-Hant': '讚美', 'zh-Hans': '夸夸', de: 'Sprüche' },
  description: { en: 'A phrase that suits the time of day, like the MagicMirror² classic.', es: 'Una frase según la hora del día, como el clásico de MagicMirror².', 'zh-Hant': '依一天中的時段顯示一句話，就像 MagicMirror² 的經典模組。', 'zh-Hans': '按一天中的时段显示一句话，就像 MagicMirror² 的经典模块。', de: 'Ein Spruch passend zur Tageszeit, wie der Klassiker von MagicMirror².' },
  icon: 'quote',
  category: 'fun',
  tags: ['magicmirror', 'motivation'],
  size: { min: { w: 200, h: 80 }, preferred: { w: 600, h: 220 } },
  options: t.object({
    morning: listField({ en: 'Morning (3–12 h)', es: 'Mañana (3–12 h)', 'zh-Hant': '早上（3–12 時）', 'zh-Hans': '早上（3–12 时）', de: 'Morgens (3–12 Uhr)' }),
    afternoon: listField({ en: 'Afternoon (12–17 h)', es: 'Tarde (12–17 h)', 'zh-Hant': '下午（12–17 時）', 'zh-Hans': '下午（12–17 时）', de: 'Nachmittags (12–17 Uhr)' }),
    evening: listField({ en: 'Evening and night', es: 'Noche', 'zh-Hant': '傍晚與夜間', 'zh-Hans': '傍晚和夜间', de: 'Abends und nachts' }),
    anytime: listField({ en: 'Any time', es: 'A cualquier hora', 'zh-Hant': '任何時段', 'zh-Hans': '任何时段', de: 'Jederzeit' }),
    changeMs: t.duration({ default: 30 * 60_000, min: 60_000, label: { en: 'Change every', es: 'Cambia cada', 'zh-Hant': '更換間隔', 'zh-Hans': '切换间隔', de: 'Wechselt alle' } }),
    maxSize: t.integer({ default: DEFAULT_MAX, min: 16, max: 200, unit: 'px', slider: true, label: { en: 'Largest letter size', es: 'Tamaño máximo de letra', 'zh-Hant': '最大字級', 'zh-Hans': '最大字号', de: 'Größte Schriftgröße' } }),
    align: t.enum(['left', 'center', 'right'] as const, { label: { en: 'Alignment', es: 'Alineación', 'zh-Hant': '對齊', 'zh-Hans': '对齐', de: 'Ausrichtung' }, labels: { left: { en: 'Left', es: 'Izquierda', 'zh-Hant': '靠左', 'zh-Hans': '左对齐', de: 'Links' }, center: { en: 'Centre', es: 'Centro', 'zh-Hant': '置中', 'zh-Hans': '居中', de: 'Mitte' }, right: { en: 'Right', es: 'Derecha', 'zh-Hant': '靠右', 'zh-Hans': '右对齐', de: 'Rechts' } } }),
  }),
  redraw: 'minute',
  render(g, { box, options, now, theme, kit, pickLanguage }) {
    const text = pick(phrasesFor(options, pickLanguage), now, options.changeMs);
    if (!text) return;
    const family = theme.fonts.sans;
    // The largest size at which it fits in up to four lines without an
    // ellipsis and without cutting a word in two («Respi / ra.»).
    // Chinese and Japanese break between any two characters: no words to keep.
    const words = /[\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(text) ? [] : text.split(/\s+/).filter(Boolean);
    // Left at its default, the limit grows in a big tile; set by the user, it is the limit.
    const max = options.maxSize === DEFAULT_MAX ? Math.max(DEFAULT_MAX, Math.min(box.h * (box.w >= box.h * 4 ? 0.36 : 0.28), box.w * 0.2)) : options.maxSize;
    let size = Math.round(clamp(max, 12, box.h));
    let lines: string[] = [];
    for (; size >= 12; size -= 2) {
      const maxLines = Math.max(1, Math.min(4, Math.floor(box.h / (size * 1.2))));
      lines = kit.wrapLines(g, text, box.w, maxLines, { size, family });
      const whole = words.every((w) => kit.measureTracked(g, w, { size, family }) <= box.w);
      if (whole && lines.length * size * 1.2 <= box.h && !lines.at(-1)?.endsWith('…')) break;
    }
    const lh = size * 1.2;
    const top = box.y + (box.h - lines.length * lh) / 2 + size * 0.85;
    const x = options.align === 'center' ? box.x + box.w / 2 : options.align === 'right' ? box.x + box.w : box.x;
    lines.forEach((l, i) => kit.drawTracked(g, l, x, top + i * lh, { size, family, color: theme.colors.ink, align: options.align }));
  },
  // Needs no data: the built-in phrases are its sample.
  demo: () => ({}),
});
