// Small stand-ins for the Floot design kit the app used: buttons, fields, toggles,
// dialogs, a spinner and toasts, styled with the same tokens (see styles.css).
import React, { createContext, useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import s from "./ui.module.css";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

type Variant = "primary" | "outline" | "ghost" | "destructive";
type Size = "md" | "sm" | "icon";
export const buttonClass = (variant: Variant = "primary", size: Size = "md", extra?: string) =>
  cx(s.btn, s[variant], size !== "md" && s[size], extra);

export function Button({ variant, size, className, type = "button", ...rest }:
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size }) {
  return <button type={type} className={buttonClass(variant, size, className)} {...rest} />;
}

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...rest }, ref) => <input ref={ref} className={cx(s.input, className)} {...rest} />
);
export const Textarea = ({ className, ...rest }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) =>
  <textarea className={cx(s.input, s.textarea, className)} {...rest} />;
export const Checkbox = ({ className, ...rest }: React.InputHTMLAttributes<HTMLInputElement>) =>
  <input type="checkbox" className={cx(s.check, className)} {...rest} />;
export const Select = ({ className, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement>) =>
  <select className={cx(s.input, s.select, className)} {...rest} />;
export const Spinner = () => <span className={s.spinner} role="status" aria-label="Loading" />;

// ---- Toggle group (one choice)
const TG = createContext<{ value: string; set: (v: string) => void; size?: "sm" }>({ value: "", set: () => {} });
export function ToggleGroup({ value, onValueChange, size, children, ...rest }:
  { value: string; onValueChange: (v: string) => void; size?: "sm"; children: React.ReactNode; "aria-label"?: string; type?: "single" }) {
  return (
    <TG.Provider value={{ value, set: onValueChange, size }}>
      <div role="radiogroup" aria-label={rest["aria-label"]} className={cx(s.toggles, size === "sm" && s.togglesSm)}>{children}</div>
    </TG.Provider>
  );
}
export function ToggleGroupItem({ value, disabled, children }: { value: string; disabled?: boolean; children: React.ReactNode }) {
  const g = useContext(TG);
  const on = g.value === value;
  return (
    <button type="button" role="radio" aria-checked={on} disabled={disabled} className={cx(s.toggle, on && s.toggleOn)}
      onClick={() => g.set(value)}>{children}</button>
  );
}

// ---- Dialog
const DialogCtx = createContext<(o: boolean) => void>(() => {});
export function Dialog({ open, onOpenChange, children }: { open: boolean; onOpenChange: (o: boolean) => void; children: React.ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onOpenChange(false);
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [open, onOpenChange]);
  if (!open) return null;
  return createPortal(
    <DialogCtx.Provider value={onOpenChange}>
      <div className={s.overlay} onMouseDown={(e) => e.target === e.currentTarget && onOpenChange(false)}>{children}</div>
    </DialogCtx.Provider>,
    document.body
  );
}
export function DialogContent({ className, children }: { className?: string; children: React.ReactNode }) {
  const close = useContext(DialogCtx);
  return (
    <div role="dialog" aria-modal="true" className={cx(s.dialog, className)}>
      <button type="button" className={s.close} aria-label="Close" onClick={() => close(false)}>×</button>
      {children}
    </div>
  );
}
export const DialogHeader = ({ children }: { children: React.ReactNode }) => <div className={s.dHeader}>{children}</div>;
export const DialogTitle = ({ children }: { children: React.ReactNode }) => <h2 className={s.dTitle}>{children}</h2>;
export const DialogDescription = ({ children }: { children: React.ReactNode }) => <p className={s.dDesc}>{children}</p>;
export const DialogFooter = ({ children }: { children: React.ReactNode }) => <div className={s.dFooter}>{children}</div>;

// ---- Toasts
type T = { id: number; text: string; tone: "" | "success" | "error" };
let push: (t: Omit<T, "id">) => void = () => {};
export const toast = Object.assign((text: string) => push({ text, tone: "" }), {
  success: (text: string) => push({ text, tone: "success" }),
  error: (text: string) => push({ text, tone: "error" }),
});
export function Toaster() {
  const [items, setItems] = useState<T[]>([]);
  useEffect(() => {
    let n = 0;
    push = (t) => {
      const id = ++n;
      setItems((xs) => [...xs, { ...t, id }]);
      setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 4000);
    };
    return () => { push = () => {}; };
  }, []);
  return (
    <div className={s.toasts} role="status" aria-live="polite">
      {items.map((t) => <div key={t.id} className={cx(s.toast, t.tone && s[t.tone])}>{t.text}</div>)}
    </div>
  );
}
