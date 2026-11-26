type Kind = 'light' | 'medium' | 'success' | 'error';
const PATTERNS: Record<Kind, number | number[]> = {
  light: 10, medium: 20, success: [15, 40, 25], error: [40, 60, 40],
};

let label: HTMLLabelElement | null = null;
function iosTick() {
  if (!label) {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.id = '__haptic';
    input.style.cssText = 'position:fixed;opacity:0;pointer-events:none;';
    label = document.createElement('label');
    label.htmlFor = input.id;
    label.style.cssText = 'position:fixed;opacity:0;pointer-events:none;';
    document.body.append(input, label);
  }
  label.click();
}

export function haptic(kind: Kind = 'light') {
  if (typeof navigator === 'undefined') return;
  if ('vibrate' in navigator) { navigator.vibrate(PATTERNS[kind]); return; }
  iosTick();
  if (kind === 'success' || kind === 'error') setTimeout(iosTick, 90);
}