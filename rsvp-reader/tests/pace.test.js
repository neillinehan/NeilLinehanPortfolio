import test from 'node:test';
import assert from 'node:assert/strict';
import { Clock, SpeedSlide, FASTEST, SLOWEST } from '../js/pace.js';

/** Plays `weights` on a screen that refreshes every `frame` ms; returns ms taken per word. */
function play(weights, wpm, frame = 1000 / 60) {
  const clock = new Clock();
  clock.start(wpm, weights[0]);
  const times = [];
  let t = 0, shownAt = 0;
  for (let i = 0; i < weights.length;) {
    t += frame;
    if (clock.tick(frame, wpm, weights[i])) { times.push(t - shownAt); shownAt = t; i++; }
  }
  return times;
}

test('the average speed is exact on a 60 Hz screen, at every speed', () => {
  for (const wpm of [100, 237, 300, 455, 600, 1000]) {
    const weights = Array.from({ length: 3000 }, (_, i) => 0.7 + (i % 7) * 0.1);
    const mean = weights.reduce((a, b) => a + b) / weights.length;
    const times = play(weights.map((w) => w / mean), wpm).slice(10); // after the gentle start
    const real = times.length / (times.reduce((a, b) => a + b) / 60000);
    assert.ok(Math.abs(real / wpm - 1) < 0.003, `asked for ${wpm}, got ${real.toFixed(1)}`);
  }
});

test('the first words come slower, then it settles', () => {
  const times = play(Array(20).fill(1), 300);
  assert.ok(times[0] > times[5] * 1.4);
  assert.ok(Math.abs(times[10] - 200) < 20);
});

test('a stall never makes words fly past unseen', () => {
  const clock = new Clock();
  clock.start(300, 1);
  let shown = 0;
  for (let i = 0; i < 5; i++) if (clock.tick(5000, 300, 1)) shown++;
  assert.ok(shown <= 2);
});

const hold = (sign) => { const s = new SpeedSlide(); s.start(0, 200, 300, sign); return s; };
/** Slides from the current spot to `to` over `ms`, then rests long enough to count. */
function slide(s, t, from, to, ms = 300) {
  for (let i = 1; i <= 20; i++) s.move(t + ms * i / 20, from + (to - from) * i / 20);
  return t + ms;
}

test('right is faster, left is slower, and it can be swapped', () => {
  let s = hold(1); slide(s, 0, 200, 300); assert.ok(s.wpm > 450);
  s = hold(1); slide(s, 0, 200, 100); assert.ok(s.wpm < 200);
  s = hold(-1); slide(s, 0, 200, 300); assert.ok(s.wpm < 200);
});

test('a wobbling thumb changes nothing', () => {
  const s = hold(1);
  for (let t = 16; t < 5000; t += 16) s.move(t, 200 + 6 * Math.sin(t / 90));
  assert.equal(s.wpm, 300);
});

test('a thumb that creeps slowly over a long hold changes nothing', () => {
  const s = hold(1);
  for (let t = 16; t < 20000; t += 16) s.move(t, 200 + t * 0.004); // 80 px over 20 seconds
  assert.equal(s.wpm, 300);
});

test('leaving the dead zone never makes the speed leap', () => {
  const s = hold(1);
  let before = 300;
  for (let x = 200, t = 0; x < 320; x += 2, t += 16) {
    const now = s.move(t, x);
    assert.ok(Math.abs(now - before) <= 15, `${before} -> ${now}`);
    before = now;
  }
});

test('after resting mid-slide, small wobbles are ignored again', () => {
  const s = hold(1);
  let t = slide(s, 0, 200, 260);
  const settled = s.wpm;
  for (let k = 0; k < 40; k++) s.move(t += 700, 260 + (k % 2 ? 4 : -4));
  assert.equal(s.wpm, settled);
});

test('the speed stays in range and turns round at once at the ends', () => {
  const s = hold(1);
  let t = slide(s, 0, 200, 900, 600);
  assert.equal(s.wpm, FASTEST);
  slide(s, t, 900, 860, 100);
  assert.ok(s.wpm < 850, `still ${s.wpm}`);
  const slow = hold(1);
  slide(slow, 0, 200, -500, 600);
  assert.equal(slow.wpm, SLOWEST);
});

test('a jerk as the thumb leaves the screen does not stick', () => {
  const s = hold(1);
  s.move(1000, 201);
  slide(s, 1000, 200, 290, 60); // a sneeze: 90 px in 60 ms, then up
  assert.notEqual(s.wpm, 300);
  assert.equal(s.end(1065), 300);
});

test('a deliberate slide is kept', () => {
  const s = hold(1);
  const t = slide(s, 0, 200, 260, 300);
  const chosen = s.wpm;
  assert.equal(s.end(t + 200), chosen);
});

// ---- Swipes, while the words go by on their own ----

const swipe = (sign = 1) => { const s = new SpeedSlide(); s.start(0, 200, 300, sign, 'swipe'); return s; };

test('a quick swipe counts right up to the moment the thumb leaves', () => {
  for (const ms of [70, 120, 200, 400]) {
    const s = swipe(), t = slide(s, 0, 200, 290, ms), shown = s.wpm;
    assert.ok(shown > 380 && shown < 430, `${ms} ms: ${shown}`);
    assert.equal(s.end(t), shown, `${ms} ms`);
  }
});

test('a flick after a pause in mid-touch counts too', () => {
  const s = swipe();
  s.move(900, 201);
  slide(s, 900, 200, 290, 70);
  assert.ok(s.end(972) > 380);
});

test('after a careful swipe, the roll of a lifting thumb does not count', () => {
  const s = swipe();
  let t = slide(s, 0, 200, 260, 500);
  const chosen = s.wpm;
  t += 400; // it rests on the number it wants
  slide(s, t, 260, 272, 60);
  assert.notEqual(s.wpm, chosen);
  assert.equal(s.end(t + 62), chosen);
});

test('a swipe changes the speed less than the same slide during a hold', () => {
  const held = hold(1), swiped = swipe();
  slide(held, 0, 200, 300); slide(swiped, 0, 200, 300);
  assert.ok(swiped.wpm > 350 && swiped.wpm < held.wpm - 50, `${swiped.wpm} and ${held.wpm}`);
});

test('a touch that hardly moves is no swipe', () => {
  const s = swipe();
  for (let t = 16; t < 400; t += 16) s.move(t, 200 + 7 * Math.sin(t / 60));
  assert.equal(s.end(400), 300);
});
