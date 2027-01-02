// When to show the next word, and how a sliding thumb changes the speed.
//
// Nothing here touches the screen, so all of it can be tested with Node.

export const SLOWEST = 100, FASTEST = 1000, START_SPEED = 250; // words a minute

const clampSpeed = (wpm) => Math.min(FASTEST, Math.max(SLOWEST, wpm));

/**
 * Keeps time while words are playing.
 *
 * It adds up how many average words' worth of time has passed and moves on when
 * the current word has had its share. Whatever is left over carries into the
 * next word, so rounding to the screen's 60 refreshes a second never adds up
 * and the average speed stays exact, even while the speed is changing.
 */
export class Clock {
  /** `rested` is how long the first word has already been on screen, in ms. */
  start(wpm, weight, rested = 0) {
    this.count = 0;
    // The first word has been in view since the thumb went down.
    this.spent = Math.min(rested * wpm / 60000, weight * 0.6);
  }

  /** Call once per screen refresh. True means "show the next word now". */
  tick(ms, wpm, weight) {
    // A stall (another app in the way, say) must not swallow words.
    const step = Math.min(ms, 50) * wpm / 60000 * this.#easeIn();
    this.spent += step;
    if (this.spent + step / 2 < weight) return false; // +half a refresh: round to the nearest one
    this.spent -= weight;
    this.count++;
    return true;
  }

  /** The first few words come slightly slower, to give the eyes time to settle. */
  #easeIn() { return Math.min(1, 0.6 + 0.1 * this.count); }
}

const DEAD_ZONE = 10;   // px a thumb may wobble before the speed reacts
const DRIFT = 900;      // ms over which slow drift is forgiven
const REST = 600;       // ms of stillness after which wobble is ignored again
const LIFT = 90;        // ms before release that are ignored: a lifting thumb rolls
const ROLL = 25;        // px that a lifting thumb can roll; any further is a movement of its own

// px of slide that doubles (or halves) the speed: a thumb that is holding moves less than one that swipes
const DOUBLING = { hold: 105, swipe: 180 };

/**
 * Turns a thumb sliding left and right into a speed.
 *
 * Equal slides multiply the speed by equal amounts, because that is how changes
 * in pace are felt: 200 to 250 feels like 400 to 500. It works from wherever the
 * thumb was put down, so there is no spot on the screen to find.
 *
 * There are two kinds. In a 'hold' the thumb stays down to keep the words going,
 * and now and then it moves. A 'swipe' is only there to change the speed.
 */
export class SpeedSlide {
  /** `sign` is 1 when right means faster, -1 when left does. */
  start(time, x, wpm, sign = 1, kind = 'hold') {
    Object.assign(this, { wpm, sign, kind, base: wpm, anchor: x, time, x, moving: false, movedAt: time, movedX: x });
    this.past = [[time, wpm, x]];
  }

  move(time, x) {
    const dt = time - this.time;
    this.time = time;
    this.x = x;
    if (Math.abs(x - this.movedX) > 2) {
      if (this.moving && time - this.movedAt > REST) {
        this.moving = false;
        this.anchor = this.movedX; // where it has been resting
      }
      this.movedAt = time;
      this.movedX = x;
    }
    if (!this.moving) {
      // Over a long hold a thumb creeps. Let the resting point creep with it.
      this.anchor += (x - this.anchor) * (1 - Math.exp(-dt / DRIFT));
      if (Math.abs(x - this.anchor) < DEAD_ZONE) return this.wpm;
      this.moving = true;
      this.anchor = x; // start from here, so the speed never leaps
      this.base = this.wpm;
    }
    const exact = this.base * 2 ** (this.sign * (x - this.anchor) / DOUBLING[this.kind]);
    this.wpm = Math.round(clampSpeed(exact) / 5) * 5;
    if (exact !== clampSpeed(exact)) { this.anchor = x; this.base = this.wpm; } // no dead travel past the ends
    this.past.push([time, this.wpm, x]);
    if (this.past.length > 60) this.past.shift();
    return this.wpm;
  }

  /**
   * The speed to keep once the thumb is lifted.
   *
   * After a hold, the last moment doesn't count, because a thumb rolls as it
   * lifts. A swipe often ends in mid-movement, so there the last moment does
   * count, unless the thumb had come to rest and then only rolled.
   */
  end(time) {
    const before = (ms) => this.past.findLast(([t]) => t <= time - ms);
    const last = before(LIFT) ?? this.past[0];
    if (this.kind === 'swipe') {
      const earlier = before(LIFT + 80);
      const rested = earlier && Math.abs(last[2] - earlier[2]) < 3;
      if (!rested || Math.abs(this.x - last[2]) > ROLL) return this.wpm;
    }
    return (this.wpm = last[1]);
  }
}
