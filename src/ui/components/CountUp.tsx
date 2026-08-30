// CountUp.tsx — Loop 8.6: §15.7's "numbers count up on aftermath".
//
// The one piece of functional motion in §15.7 that CSS cannot do on its own.
// Meters ease, screens cross-fade and buttons press, all in a stylesheet; a
// number counting from its old value to its new one is a sequence of different
// STRINGS, and there is no CSS property that interpolates text. So this is a
// component, and it is the second JS-side motion in the game after the walkout.
//
// ---------------------------------------------------------------------------
// Three rules it has to keep, and what each one is protecting
// ---------------------------------------------------------------------------
//
// 1. REDUCED MOTION CUTS TO THE END STATE. §15.7: "disabled under
//    `prefers-reduced-motion: reduce`, which must cut to the end state rather
//    than slowing it down." So the first render under reduced motion is `to`,
//    not `from` — there is no frame where the wrong number is on screen, which
//    matters because a screen reader reads what is rendered, not what it is
//    animating towards.
//
// 2. IT ALWAYS ENDS ON `to`, EXACTLY. The last frame is assigned rather than
//    interpolated. A count-up that lands on $12,499 because the easing ran out
//    of frames would make §16.3 row 12's verify — "every value matches the
//    store" — false at rest, which is the only time anybody reads it.
//
// 3. THE ACCESSIBLE VALUE IS THE FINAL ONE. The animating digits are
//    `aria-hidden` and the real value sits beside them in a visually-hidden
//    span, so assistive tech is told the number once, correctly, instead of
//    being handed sixty intermediate values or a mid-animation snapshot.
//
// NO STYLESHEET. §15.9's CSS line has 270 bytes of headroom and three loops
// running have handed it forward unmoved; a component whose entire visual
// contribution is "the same text as before" has no business spending any of
// them. The visually-hidden span uses the `sr-only` class index.css already
// carries.

import { useEffect, useRef, useState } from 'preact/hooks';
import { prefersReducedMotion } from './Walkout';

/** Long enough to read as motion, short enough that nobody waits for it.
 *  `--dur-slow` is 420ms; a count wants about twice that to be legible. */
const COUNT_MS = 800;

interface CountUpProps {
  /** Where the number starts — the value before the fight. */
  from: number;
  /** Where it lands, exactly. */
  to: number;
  /** Renders one frame's value as the string the player reads. Currency,
   *  a `#` prefix, a thousands separator — all of it belongs to the caller,
   *  because this component knows about numbers and not about money. */
  format: (value: number) => string;
}

export function CountUp({ from, to, format }: CountUpProps) {
  const reduced = prefersReducedMotion();
  const [value, setValue] = useState(reduced ? to : from);
  const frame = useRef(0);

  useEffect(() => {
    if (reduced || from === to) {
      setValue(to);
      return;
    }
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / COUNT_MS);
      // Ease-out cubic: fast off the mark, settling into the final value. The
      // same curve the meters use, so a purse and a health bar arriving on the
      // same screen feel like one event rather than two.
      const eased = 1 - (1 - t) ** 3;
      // `t === 1` assigns rather than interpolates — rule 2 above.
      setValue(t === 1 ? to : Math.round(from + (to - from) * eased));
      if (t < 1) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [from, to, reduced]);

  return (
    <>
      <span aria-hidden="true">{format(value)}</span>
      <span class="sr-only">{format(to)}</span>
    </>
  );
}
