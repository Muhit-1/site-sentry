const OUT = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

/**
 * Inline `animation` value for the page-load sequence. Keeping delays next to the element
 * makes the order of the sequence easy to read and change.
 *
 *   anim('ss-up', 0.7, 0.9)  →  "ss-up 0.7s <ease> 0.9s both"
 */
export function anim(name: string, durationSec: number, delaySec = 0, ease: string = OUT): { animation: string } {
  return { animation: `${name} ${durationSec}s ${ease} ${delaySec}s both` };
}

export const EASE_OUT = OUT;
export const EASE_WIPE = 'cubic-bezier(0.6, 0, 0.2, 1)';
