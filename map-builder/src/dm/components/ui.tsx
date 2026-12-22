import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { Check, ChevronDown, Minus, Plus } from "lucide-react";

/** Close a popover on outside pointer-down or Escape. */
export function useDismiss(ref: RefObject<HTMLElement | null>, open: boolean, close: () => void): void {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [ref, open, close]);
}

// ─── Select ──────────────────────────────────────────────────────────────────

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
}

/** A styled single-select listbox (WAI-ARIA "select-only combobox" pattern). */
export function Select<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: SelectOption<T>[];
  onChange: (v: T) => void;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  const current = options.find((o) => o.value === value) ?? options[0];

  useDismiss(root, open, () => setOpen(false));

  const openAt = (i: number) => {
    setActive(Math.max(0, Math.min(options.length - 1, i)));
    setOpen(true);
  };
  const choose = (i: number) => {
    onChange(options[i].value);
    setOpen(false);
  };

  return (
    <div className="select" ref={root}>
      <button
        type="button"
        className="select-trigger"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        onClick={() => (open ? setOpen(false) : openAt(options.indexOf(current)))}
        onKeyDown={(e) => {
          const i = options.indexOf(current);
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            openAt(i);
            return;
          }
          if (!open) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(options.length - 1, a + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(0, a - 1));
          } else if (e.key === "Home") {
            e.preventDefault();
            setActive(0);
          } else if (e.key === "End") {
            e.preventDefault();
            setActive(options.length - 1);
          } else if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            choose(active);
          } else if (e.key === "Tab") {
            setOpen(false);
          }
        }}
      >
        <span>{current.label}</span>
        {current.hint && <span className="hint num">{current.hint}</span>}
        <ChevronDown size={14} aria-hidden style={current.hint ? undefined : { marginLeft: "auto" }} />
      </button>
      {open && (
        <ul className="listbox" role="listbox" id={`${id}-list`} aria-label={label}>
          {options.map((o, i) => (
            <li
              key={o.value}
              id={`${id}-${i}`}
              role="option"
              aria-selected={o.value === value}
              data-active={i === active}
              onPointerEnter={() => setActive(i)}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => choose(i)}
            >
              <span className="check">{o.value === value && <Check size={14} aria-hidden />}</span>
              {o.label}
              {o.hint && <span className="hint">{o.hint}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ─── Stepper ─────────────────────────────────────────────────────────────────

/** − value + with keyboard support (WAI-ARIA spinbutton). */
export function Stepper({
  value,
  min,
  max,
  step,
  onChange,
  label,
  format = (v) => String(v),
  unit,
  disabled,
  full,
  bigStep,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  label: string;
  format?: (v: number) => string;
  unit?: string;
  disabled?: boolean;
  full?: boolean;
  bigStep?: number;
}) {
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v / step) * step));
  const set = (v: number) => {
    const next = clamp(v);
    if (next !== value) onChange(next);
  };
  return (
    <div className={`stepper ${disabled ? "disabled" : ""} ${full ? "full" : ""}`}>
      <button
        type="button"
        tabIndex={-1}
        aria-label={`Decrease ${label}`}
        disabled={disabled || value <= min}
        onClick={() => set(value - step)}
      >
        <Minus size={14} aria-hidden />
      </button>
      <span
        className="value"
        role="spinbutton"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={`${format(value)}${unit ? ` ${unit}` : ""}`}
        aria-disabled={disabled || undefined}
        onKeyDown={(e) => {
          if (disabled) return;
          const big = bigStep ?? step * 10;
          const map: Record<string, number> = {
            ArrowUp: value + step,
            ArrowRight: value + step,
            ArrowDown: value - step,
            ArrowLeft: value - step,
            PageUp: value + big,
            PageDown: value - big,
            Home: min,
            End: max,
          };
          if (e.key in map) {
            e.preventDefault();
            set(map[e.key]);
          }
        }}
      >
        {format(value)}
        {unit && <span className="unit"> {unit}</span>}
      </span>
      <button
        type="button"
        tabIndex={-1}
        aria-label={`Increase ${label}`}
        disabled={disabled || value >= max}
        onClick={() => set(value + step)}
      >
        <Plus size={14} aria-hidden />
      </button>
    </div>
  );
}

// ─── Switch ──────────────────────────────────────────────────────────────────

export function Switch({
  checked,
  onChange,
  children,
  hint,
  disabled,
  tone,
  className = "",
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  children: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
  tone?: "table";
  className?: string;
}) {
  return (
    <label className={`switch ${tone ?? ""} ${className}`}>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="text">
        <span>{children}</span>
        {hint && <small>{hint}</small>}
      </span>
    </label>
  );
}

// ─── Brand mark ──────────────────────────────────────────────────────────────

/** A 3×3 grid with one square lit amber: the square the players can see. */
export function Mark() {
  return (
    <svg className="mark" viewBox="0 0 22 22" aria-hidden>
      <rect x="0.5" y="0.5" width="21" height="21" rx="5" fill="var(--surface-2)" stroke="var(--line-strong)" />
      <path d="M8 3v16M14 3v16M3 8h16M3 14h16" stroke="var(--fg-3)" strokeWidth="1" />
      <rect x="8.5" y="8.5" width="5" height="5" rx="0.5" fill="var(--table)" />
    </svg>
  );
}

export const IS_MAC = typeof navigator !== "undefined" && /mac/i.test(navigator.platform);
export const MOD = IS_MAC ? "⌘" : "Ctrl";
