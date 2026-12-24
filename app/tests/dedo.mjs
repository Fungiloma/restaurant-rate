// Toques de verdad por CDP: pasan por el desplazamiento y los gestos del navegador, no como los clics simulados.
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** `path`: puntos [x, y] por los que pasa el dedo. `hold`: cuánto espera antes de moverse o de levantarse. */
export async function finger(page, path, { hold = 0, steps = 12, end = 'touchEnd' } = {}) {
  const cdp = await page.context().newCDPSession(page), send = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p[0], y: p[1] }] : [] });
  await send('touchStart', path[0]);
  if (hold) await wait(hold);
  for (let i = 1; i < path.length; i++) for (let s = 1; s <= steps; s++) {
    const [a, b] = [path[i - 1], path[i]];
    await send('touchMove', [a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps]);
    await wait(8);
  }
  await send(end);
  await cdp.detach();
  await wait(60);
}
/** Desplazamiento con inercia, como el de un pulgar. */
export async function fling(page, x, y, yDistance) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.synthesizeScrollGesture', { x, y, yDistance, xDistance: 0, gestureSourceType: 'touch', speed: 3000, preventFling: false });
  await cdp.detach();
  await wait(60);
}
