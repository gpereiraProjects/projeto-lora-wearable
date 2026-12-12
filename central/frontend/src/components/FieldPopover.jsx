import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { popoverPosition } from "../utils/fieldUtils.js";

export function FieldPopover({ anchor, open, onClose, onReady, popupRef, children, width = 320, maxHeight = 380, matchWidth = false, ...props }) {
  const [position, setPosition] = useState(null);
  const close = useRef(onClose);
  close.current = onClose;
  const ready = useRef(onReady);
  ready.current = onReady;
  const host = open && anchor.current ? anchor.current.closest("dialog") ?? document.body : null;

  useLayoutEffect(() => {
    if (!open || !host || !popupRef.current) return;
    const popup = popupRef.current;
    // The top layer keeps the menu above clipped cards and inside native modal dialogs.
    if (popup.showPopover) popup.showPopover();
    const update = () => {
      const rect = anchor.current.getBoundingClientRect();
      const view = window.visualViewport;
      const viewport = {
        left: view?.offsetLeft ?? 0, top: view?.offsetTop ?? 0,
        width: view?.width ?? window.innerWidth, height: view?.height ?? window.innerHeight,
      };
      if (rect.bottom < viewport.top || rect.top > viewport.top + viewport.height || anchor.current.matches(":disabled")) {
        close.current(false); return;
      }
      const initial = popoverPosition(rect, viewport, width, maxHeight, matchWidth);
      popup.style.width = `${initial.width}px`;
      setPosition(popoverPosition(rect, viewport, width, Math.min(maxHeight, popup.scrollHeight + 2), matchWidth));
    };
    update();
    const outside = (event) => {
      const target = event.target;
      if (!popup.contains(target) && !anchor.current.contains(target) && ![...(anchor.current.labels ?? [])].some((label) => label.contains(target))) close.current(false);
    };
    const escape = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault(); event.stopPropagation(); close.current(true);
    };
    const focus = (event) => {
      if (!popup.contains(event.target) && !anchor.current.contains(event.target)) close.current(false);
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape, true);
    document.addEventListener("focusin", focus);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    window.visualViewport?.addEventListener("resize", update);
    window.visualViewport?.addEventListener("scroll", update);
    const observer = new ResizeObserver(update);
    observer.observe(anchor.current);
    return () => {
      observer.disconnect();
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape, true);
      document.removeEventListener("focusin", focus);
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
      window.visualViewport?.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("scroll", update);
      if (popup.hidePopover && popup.matches(":popover-open")) popup.hidePopover();
    };
  }, [open, host, anchor, popupRef, width, maxHeight, matchWidth]);

  useLayoutEffect(() => { if (open && position) ready.current?.(); }, [open, position]);

  if (!host) return null;
  return createPortal(<div {...props} ref={popupRef} popover="manual"
    className={`lg-field-popover ${props.className ?? ""}`} data-placement={position?.placement}
    style={position ? { left: position.left, top: position.top, width: position.width, maxHeight: position.maxHeight } : { visibility: "hidden" }}>
    {children}
  </div>, host);
}

// Text proxies retain FormData, required, form.reset() and namedItem(...).focus().
// They never display an OS picker and are not part of the accessibility tree.
// Triggers have no form owner, avoiding a namedItem collision when id === name.
export function useFieldValue({ value, defaultValue = "", onChange, anchor, validity = "" }) {
  const controlled = value !== undefined;
  const [local, setLocal] = useState(String(defaultValue ?? ""));
  const [invalid, setInvalid] = useState(false);
  const proxy = useRef(null);
  const current = String(controlled ? value ?? "" : local);
  const message = typeof validity === "function" ? validity(current) : validity;
  useLayoutEffect(() => { proxy.current?.setCustomValidity(message); }, [message, current]);
  useEffect(() => {
    const form = proxy.current?.form;
    const reset = () => { if (!controlled) setLocal(String(defaultValue ?? "")); setInvalid(false); };
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  }, [controlled, defaultValue]);
  const change = (next) => {
    next = String(next);
    if (next === current) return;
    if (!controlled) setLocal(next);
    setInvalid(false);
    const input = proxy.current;
    // Bypass React's value tracker so ancestor form onChange/onInput handlers also run.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, next);
    const nativeEvent = new Event("input", { bubbles: true });
    // Notify the field before React can restore a controlled proxy during bubbling.
    onChange?.({ type: "change", target: input, currentTarget: input, nativeEvent,
      preventDefault: () => nativeEvent.preventDefault(), stopPropagation: () => nativeEvent.stopPropagation() });
    input.dispatchEvent(nativeEvent);
  };
  return { current, change, invalid, proxy, proxyProps: {
    ref: proxy, type: "text", className: "lg-field-proxy", tabIndex: -1, "aria-hidden": true,
    value: current, onChange: () => {}, onFocus: () => anchor.current?.focus(),
    onInvalid: (event) => { event.preventDefault(); setInvalid(true); anchor.current?.focus(); },
  } };
}
