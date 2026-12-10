"use client";

// Значок «?» со всплывающей подсказкой: открывается при наведении мыши,
// по нажатию на телефоне и с клавиатуры; закрывается нажатием мимо и по Esc.
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

const EDGE = 8; // минимальный отступ подсказки от края экрана
const GAP = 6; // расстояние между значком и подсказкой

type OpenState = false | "hover" | "pinned";

export function Hint({
  children,
  label = "Что это?",
  className,
}: {
  /** Текст подсказки */
  children: ReactNode;
  /** Название кнопки для экранных читалок */
  label?: string;
  className?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState<OpenState>(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);

  // Ставим подсказку под значком (или над ним, если снизу нет места) и не даём вылезти за экран
  useLayoutEffect(() => {
    const button = buttonRef.current;
    const tip = tipRef.current;
    if (!open || !button || !tip) return;
    const b = button.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const viewW = document.documentElement.clientWidth;
    const viewH = window.innerHeight;
    const left = Math.max(EDGE, Math.min(b.left + b.width / 2 - t.width / 2, viewW - EDGE - t.width));
    const fitsBelow = b.bottom + GAP + t.height <= viewH - EDGE;
    const top = fitsBelow ? b.bottom + GAP : Math.max(EDGE, b.top - GAP - t.height);
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
    tip.style.visibility = "visible";
  }, [open]);

  // Пока подсказка открыта: Esc, нажатие мимо, прокрутка и поворот экрана её закрывают
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (buttonRef.current?.contains(target) || tipRef.current?.contains(target)) return;
      close();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-expanded={open !== false}
        aria-describedby={open ? id : undefined}
        onClick={() => setOpen((v) => (v === "pinned" ? false : "pinned"))}
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse") setOpen((v) => v || "hover");
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") setOpen((v) => (v === "hover" ? false : v));
        }}
        onFocus={() => setOpen((v) => v || "hover")}
        onBlur={() => setOpen(false)}
        className={cn(
          // Видимый кружок 18px, область нажатия — 44px (за счёт невидимой подложки)
          "relative inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-[var(--border-field)] align-middle font-[family-name:var(--font-body)] text-[11px] font-semibold leading-none text-[var(--text-3)] outline-none transition-colors duration-[var(--duration-press)] before:absolute before:-inset-[13px] before:content-[''] hover:border-[var(--points)] hover:text-[var(--points-ink)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] aria-expanded:border-[var(--points)] aria-expanded:bg-[var(--points-bg)] aria-expanded:text-[var(--points-ink)]",
          className
        )}
      >
        <span aria-hidden>?</span>
      </button>
      {open
        ? createPortal(
            <div
              ref={tipRef}
              id={id}
              role="tooltip"
              style={{ visibility: "hidden", left: 0, top: 0 }}
              className="fixed z-[70] w-max max-w-[min(300px,calc(100vw-16px))] space-y-1.5 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-left text-[13px] font-normal normal-case leading-snug tracking-normal text-[var(--text-2)] shadow-[var(--shadow-popover)]"
            >
              {children}
            </div>,
            document.body
          )
        : null}
    </>
  );
}
