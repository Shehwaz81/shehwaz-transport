"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

/*
 * The hero picture, twice: the truck as it looks from the road, and the same frame with the
 * trailer's side wall cut away. A lens that follows the pointer shows the second through the
 * first, so a visitor can look inside trailer 8007. The switch below changes what is loaded.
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

// Critically damped spring: follows with weight, never overshoots, and can be re-aimed mid-flight.
function spring(response: number) {
  const k = ((2 * Math.PI) / response) ** 2;
  const c = 2 * Math.sqrt(k);
  return (s: { x: number; v: number }, to: number, dt: number) => {
    s.v += (-k * (s.x - to) - c * s.v) * dt;
    s.x += s.v * dt;
    return Math.abs(s.x - to) > 0.3 || Math.abs(s.v) > 3;
  };
}
const follow = spring(0.32);
const breathe = spring(0.45);

export function XrayHero({
  children,
  lead,
}: {
  children: React.ReactNode;
  lead: React.ReactNode;
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const plateRef = useRef<HTMLDivElement>(null);
  const [load, setLoad] = useState<(typeof loads)[number]["id"]>("full");
  const [open, setOpen] = useState(false);
  const openRef = useRef(open);

  useEffect(() => {
    openRef.current = open;
    // nudges the loop below; it reads openRef
    plateRef.current?.dispatchEvent(new Event("lens:wake"));
  }, [open]);

  useEffect(() => {
    const section = sectionRef.current!;
    const plate = plateRef.current!;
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
    let pressed = false;
    let sweepStart = 0; // 0 = not sweeping
    let raf = 0;
    let last = 0;

    const paint = () => {
      plate.style.setProperty("--x", `${x.x.toFixed(1)}px`);
      plate.style.setProperty("--y", `${y.x.toFixed(1)}px`);
      plate.style.setProperty("--r", `${Math.max(0, r.x).toFixed(1)}px`);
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
      const tr = openRef.current
        ? Math.hypot(pw, ph)
        : base * (pressed ? 1.3 : 1);
      let moving = false;
      if (still) {
        x.x = tx;
        y.x = ty;
        r.x = tr;
      } else {
        moving = follow(x, tx, dt) || moving;
        moving = follow(y, ty, dt) || moving;
        moving = breathe(r, tr, dt) || moving;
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
      base = Math.min(170, Math.max(64, pw * 0.11));
      if (!held && !sweepStart) rest();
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

    const aim = (e: PointerEvent) => {
      // over the buttons the lens stays where it was, so pressing one does not drag it off the trailer
      if ((e.target as Element).closest("a, button")) return;
      const b = plate.getBoundingClientRect();
      tx = e.clientX - b.left;
      ty = e.clientY - b.top;
      held = true;
      sweepStart = 0;
      plate.dataset.used = "true";
      wake();
    };
    const down = (e: PointerEvent) => {
      pressed = !(e.target as Element).closest("a, button");
      aim(e);
    };
    const up = () => {
      pressed = false;
      wake();
    };
    const leave = () => {
      held = false;
      pressed = false;
      rest();
      wake();
    };
    section.addEventListener("pointermove", aim);
    section.addEventListener("pointerdown", down);
    section.addEventListener("pointerup", up);
    section.addEventListener("pointerleave", leave);
    section.addEventListener("pointercancel", leave);
    plate.addEventListener("lens:wake", wake);

    return () => {
      window.clearTimeout(first);
      cancelAnimationFrame(raf);
      ro.disconnect();
      section.removeEventListener("pointermove", aim);
      section.removeEventListener("pointerdown", down);
      section.removeEventListener("pointerup", up);
      section.removeEventListener("pointerleave", leave);
      section.removeEventListener("pointercancel", leave);
      plate.removeEventListener("lens:wake", wake);
    };
  }, []);

  return (
    <section
      ref={sectionRef}
      className="xray on-navy relative isolate h-svh min-h-[46rem] overflow-hidden text-white"
    >
      <div ref={plateRef} className="xray-plate" data-open={open}>
        <Image
          src="/images/rig-dusk.webp"
          alt="Shehwaz Transport unit 878, a white Freightliner with royal-blue fenders, and trailer 8007 on the Windsor riverfront at dusk, with Detroit across the river."
          fill
          priority
          sizes="(min-aspect-ratio: 5/4) 100vw, 130vw"
          className="object-cover object-bottom"
        />
        <div aria-hidden className="xray-inside">
          {loads.map((l) => (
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
        <div aria-hidden className="xray-ring">
          <span>Look inside the trailer</span>
        </div>
        <div aria-hidden className="xray-road" />
      </div>

      <div className="xray-layout shell relative h-full pt-24 pb-24 sm:pt-28 md:pb-10">
        <div className="[grid-area:top]">{children}</div>
        <div className="[grid-area:lead]">{lead}</div>

        <div className="flex flex-wrap items-center gap-2 [grid-area:ctl]">
          <div
            role="group"
            aria-label="What trailer 8007 is carrying"
            className="xray-switch"
          >
            {loads.map((l) => (
              <button
                key={l.id}
                type="button"
                aria-pressed={load === l.id}
                onClick={() => setLoad(l.id)}
              >
                {l.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn btn-ghost-light min-h-11!"
            aria-pressed={open}
            onClick={() => setOpen(!open)}
          >
            {open ? "Close the trailer" : "Open the trailer"}
          </button>
        </div>
      </div>
    </section>
  );
}
