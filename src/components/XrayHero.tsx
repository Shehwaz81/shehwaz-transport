"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

/*
 * The hero picture, twice: the truck as it looks from the road, and the same frame with the
 * trailer's side wall cut away. A lens that follows the pointer shows the second through the
 * first, so a visitor can look inside the trailer. The switch below changes what is loaded.
 *
 * The lens is a round window moved with a transform, and the cutaway inside it is moved the
 * opposite way so it stays put on the truck. Nothing is repainted as it travels. It behaves
 * like a drop of glass: it stretches along its path when it moves fast, swells and magnifies
 * when pressed, and wobbles back when let go.
 *
 * A mouse carries the lens under the pointer. A finger would cover it, so on a touch screen the
 * lens is dragged from anywhere, like a trackpad: it moves by as much as the finger does, glides
 * on when flicked, stays where it is left, and jumps to a tap.
 */

const PICTURE = { w: 2688, h: 1520 };
// Where the lens waits, and the stretch of trailer it sweeps once on arrival, as fractions of the picture.
const REST = { x: 0.3, y: 0.53 };
const SWEEP = { from: 0.13, to: 0.4, ms: 2600 };

const loads = [
  { id: "full", label: "Full truckload", src: "/images/rig-dusk-full.webp" },
  {
    id: "partial",
    label: "Less than truckload",
    src: "/images/rig-dusk-partial.webp",
  },
] as const;

const STRETCH = { perSpeed: 1 / 6000, max: 0.2 }; // how far it elongates, per pixel a second of travel
const SWELL = 1.3; // how much wider it is while pressed
const ZOOM = 0.4; // how much of that swell also magnifies what is inside

// A spring that can be re-aimed mid-flight and keeps its speed. Damping 1 never overshoots; less wobbles.
function spring(response: number, damping = 1) {
  const k = ((2 * Math.PI) / response) ** 2;
  const c = 2 * damping * Math.sqrt(k);
  return (s: { x: number; v: number }, to: number, dt: number) => {
    s.v += (-k * (s.x - to) - c * s.v) * dt;
    s.x += s.v * dt;
    return Math.abs(s.x - to) > 0.3 || Math.abs(s.v) > 3;
  };
}
const follow = spring(0.32); // under the hand: weight, no overshoot
const drag = spring(0.14); // under a finger: all but one to one
const GLIDE = 0.1; // seconds of travel a flick carries on for
const settle = spring(0.42, 0.78); // let go: it carries its speed home and overshoots a little
const swell = spring(0.38, 0.62); // pressed and released: a wobble

export function XrayHero({ children }: { children: React.ReactNode }) {
  const sectionRef = useRef<HTMLElement>(null);
  const plateRef = useRef<HTMLDivElement>(null);
  const lensRef = useRef<HTMLDivElement>(null);
  const insideRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const [load, setLoad] = useState<(typeof loads)[number]["id"]>("full");

  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const done = () => setLoaded(true);
    if (document.readyState === "complete") done();
    else window.addEventListener("load", done, { once: true });
    return () => window.removeEventListener("load", done);
  }, []);

  useEffect(() => {
    const section = sectionRef.current!;
    const plate = plateRef.current!;
    const lens = lensRef.current!;
    const inside = insideRef.current!;
    const label = labelRef.current!;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let pw = 0;
    let ph = 0;
    let base = 0; // resting radius
    const place = (fx: number, fy: number) => {
      // object-fit: cover, anchored to the bottom edge
      const s = Math.max(pw / PICTURE.w, ph / PICTURE.h);
      return {
        x: (pw - PICTURE.w * s) / 2 + fx * PICTURE.w * s,
        y: ph - PICTURE.h * s + fy * PICTURE.h * s,
      };
    };

    const x = { x: 0, v: 0 };
    const y = { x: 0, v: 0 };
    const r = { x: 0, v: 0 };
    let tx = 0;
    let ty = 0;
    let held = false; // a pointer is over the picture
    let finger: { x: number; y: number; t: number; vx: number; vy: number; moved: number } | null = null;
    let parked = false; // a finger has left the lens somewhere, and it stays there
    const within = (v: number, max: number) => Math.min(max, Math.max(0, v));
    let pressed = false;
    let sweepStart = 0; // 0 = not sweeping
    let raf = 0;
    let last = 0;

    let angle = 0; // the way it is travelling

    const paint = () => {
      const s = Math.max(0.05, r.x / base);
      const speed = still ? 0 : Math.hypot(x.v, y.v);
      if (speed > 20) angle = Math.atan2(y.v, x.v);
      // longer along its path and narrower across it, so it keeps its area
      const k = 1 + Math.min(STRETCH.max, speed * STRETCH.perSpeed);
      const sx = s * k;
      const sy = s / k;
      const zoom = 1 + (s - 1) * ZOOM;
      lens.style.transform = `translate3d(${(x.x - base).toFixed(1)}px,${(y.x - base).toFixed(1)}px,0) rotate(${angle.toFixed(3)}rad) scale(${sx.toFixed(4)},${sy.toFixed(4)})`;
      // the exact inverse of the lens, times the zoom about its centre: the cutaway stays on the truck
      inside.style.transform = `translate(${base}px,${base}px) scale(${(zoom / sx).toFixed(4)},${(zoom / sy).toFixed(4)}) rotate(${(-angle).toFixed(3)}rad) translate(${(-x.x).toFixed(1)}px,${(-y.x).toFixed(1)}px)`;
      label.style.transform = `translate3d(${x.x.toFixed(1)}px,${(y.x + r.x).toFixed(1)}px,0)`;
    };

    const frame = (now: number) => {
      raf = 0;
      const dt = Math.min(0.032, (now - last) / 1000);
      last = now;
      if (sweepStart) {
        const t = Math.min(1, (now - sweepStart) / SWEEP.ms);
        const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
        const p = place(SWEEP.from + (SWEEP.to - SWEEP.from) * e, REST.y);
        tx = p.x;
        ty = p.y;
        if (t === 1) {
          sweepStart = 0;
          rest();
        }
      }
      const tr = base * (pressed ? SWELL : 1);
      let moving = false;
      if (still) {
        x.x = tx;
        y.x = ty;
        r.x = tr;
      } else {
        const to = finger ? drag : held || sweepStart ? follow : settle;
        moving = to(x, tx, dt) || moving;
        moving = to(y, ty, dt) || moving;
        moving = swell(r, tr, dt) || moving;
      }
      paint();
      if (moving || sweepStart) raf = requestAnimationFrame(frame);
    };
    const wake = () => {
      if (raf) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };

    const rest = () => {
      const p = place(REST.x, REST.y);
      tx = p.x;
      ty = p.y;
    };

    const measure = () => {
      const b = plate.getBoundingClientRect();
      pw = b.width;
      ph = b.height;
      base = Math.round(Math.min(170, Math.max(64, pw * 0.11)));
      plate.style.setProperty("--d", `${base * 2}px`);
      plate.style.setProperty("--pw", `${pw}px`);
      plate.style.setProperty("--ph", `${ph}px`);
      if (parked) {
        tx = within(tx, pw);
        ty = within(ty, ph);
      } else if (!held && !sweepStart) rest();
      wake();
    };
    const ro = new ResizeObserver(measure);
    ro.observe(plate);
    measure();
    // start settled, not flying in from the corner
    x.x = tx;
    y.x = ty;
    r.x = base;
    paint();
    plate.dataset.live = "true";

    // One pass along the trailer to show what the lens does. Any pointer takes it over at once.
    const first = still
      ? 0
      : window.setTimeout(() => {
          if (held) return;
          sweepStart = performance.now();
          wake();
        }, 900);

    const used = () => {
      sweepStart = 0;
      plate.dataset.used = "true";
      wake();
    };
    const aim = (e: PointerEvent) => {
      if (e.pointerType === "touch") {
        if (!finger) return;
        const dx = e.clientX - finger.x;
        const dy = e.clientY - finger.y;
        const dt = Math.max(1, e.timeStamp - finger.t) / 1000;
        tx = within(tx + dx, pw);
        ty = within(ty + dy, ph);
        // a short memory of the finger's speed, for the glide when it lifts
        finger = { x: e.clientX, y: e.clientY, t: e.timeStamp, vx: finger.vx * 0.4 + (dx / dt) * 0.6, vy: finger.vy * 0.4 + (dy / dt) * 0.6, moved: finger.moved + Math.abs(dx) + Math.abs(dy) };
        used();
        return;
      }
      // over the buttons the lens stays where it was, so pressing one does not drag it off the trailer
      if ((e.target as Element).closest("a, button")) return;
      const b = plate.getBoundingClientRect();
      tx = e.clientX - b.left;
      ty = e.clientY - b.top;
      held = true;
      used();
    };
    const down = (e: PointerEvent) => {
      pressed = !(e.target as Element).closest("a, button");
      if (e.pointerType !== "touch") return aim(e);
      if (!pressed) return;
      // take hold of the lens where it is, wherever the finger landed
      if (sweepStart) {
        tx = x.x;
        ty = y.x;
      }
      finger = { x: e.clientX, y: e.clientY, t: e.timeStamp, vx: 0, vy: 0, moved: 0 };
      parked = true;
      used();
    };
    const up = (e: PointerEvent) => {
      pressed = false;
      if (finger) {
        if (finger.moved < 10) {
          // a tap sends the lens there
          const b = plate.getBoundingClientRect();
          tx = within(e.clientX - b.left, pw);
          ty = within(e.clientY - b.top, ph);
        } else if (!still && e.timeStamp - finger.t < 90) {
          // a flick: it glides on to where that speed would carry it
          tx = within(tx + finger.vx * GLIDE, pw);
          ty = within(ty + finger.vy * GLIDE, ph);
        }
        finger = null;
      }
      wake();
    };
    const leave = (e: PointerEvent) => {
      pressed = false;
      // a finger that lifts, or hands over to scrolling, leaves the lens where it is
      if (e.pointerType === "touch") finger = null;
      else {
        held = false;
        if (!parked) rest();
      }
      wake();
    };
    section.addEventListener("pointermove", aim);
    section.addEventListener("pointerdown", down);
    section.addEventListener("pointerup", up);
    section.addEventListener("pointerleave", leave);
    section.addEventListener("pointercancel", leave);

    return () => {
      window.clearTimeout(first);
      cancelAnimationFrame(raf);
      ro.disconnect();
      section.removeEventListener("pointermove", aim);
      section.removeEventListener("pointerdown", down);
      section.removeEventListener("pointerup", up);
      section.removeEventListener("pointerleave", leave);
      section.removeEventListener("pointercancel", leave);
    };
  }, []);

  return (
    <section
      ref={sectionRef}
      className="xray on-navy relative isolate h-svh overflow-hidden text-white"
    >
      <div ref={plateRef} className="xray-plate">
        <Image
          src="/images/rig-dusk.webp"
          alt="A Shehwaz Transport truck, a white Freightliner with royal-blue fenders, and its dry van trailer on the Windsor riverfront at dusk, with Detroit across the river."
          fill
          preload
          fetchPriority="high"
          sizes="(min-aspect-ratio: 5/4) 100vw, 130vw"
          className="object-cover object-bottom"
        />
        <div ref={lensRef} aria-hidden className="xray-lens">
          <div ref={insideRef} className="xray-inside">
            {/* the cutaways wait for the page to load, so the picture on top of them arrives first */}
            {loaded && loads.map((l) => (
              <Image
                key={l.id}
                src={l.src}
                alt=""
                fill
                sizes="(min-aspect-ratio: 5/4) 100vw, 130vw"
                className={`object-cover object-bottom transition-opacity duration-300 ${load === l.id ? "opacity-100" : "opacity-0"}`}
              />
            ))}
          </div>
        </div>
        <span ref={labelRef} aria-hidden className="xray-label" />
        <div aria-hidden className="xray-road" />
      </div>

      <div className="shell relative flex h-full flex-col items-start justify-between pt-24 pb-24 sm:pt-28 md:pb-10">
        <div>{children}</div>
        <div role="group" aria-label="What the trailer is carrying" className="xray-switch">
          {loads.map((l) => (
            <button key={l.id} type="button" aria-pressed={load === l.id} onClick={() => setLoad(l.id)}>
              {l.label}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
