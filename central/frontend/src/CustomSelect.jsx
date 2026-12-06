import { Children, Fragment, forwardRef, isValidElement, useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { FieldPopover, useFieldValue } from "./FieldPopover.jsx";
import { matchingOption, nextEnabledOption } from "./fieldUtils.js";

const optionText = (children) => Children.toArray(children).map((child) => isValidElement(child) ? optionText(child.props.children) : String(child)).join("");
function readOptions(children, disabled = false) {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement(child)) return [];
    if (child.type === Fragment || child.type === "optgroup") return readOptions(child.props.children, disabled || child.props.disabled);
    if (child.type !== "option") return [];
    const text = optionText(child.props.children);
    return [{ value: String(child.props.value ?? text), text: child.props.label ?? text, disabled: Boolean(disabled || child.props.disabled) }];
  });
}

export const CustomSelect = forwardRef(function CustomSelect({
  children, value, defaultValue, onChange, name, id, label, required, disabled, form,
  placeholder = "Seleciona uma opção", className = "", onKeyDown, onClick, ...props
}, ref) {
  const generated = useId();
  const controlId = id ?? `select-${generated}`;
  const listId = `${controlId}-options`, labelId = label ? `${controlId}-label` : undefined;
  const options = useMemo(() => readOptions(children), [children]);
  const first = options.find((option) => !option.disabled)?.value ?? "";
  const anchor = useRef(null), popup = useRef(null), search = useRef({ text: "", at: 0 });
  useImperativeHandle(ref, () => anchor.current);
  const field = useFieldValue({ value, defaultValue: defaultValue ?? first, onChange, anchor });
  const selected = Math.max(0, options.findIndex((option) => option.value === field.current));
  const selectedOption = options.find((option) => option.value === field.current) ?? options.find((option) => !option.disabled);
  const [open, setOpen] = useState(false), [active, setActive] = useState(-1);
  const close = (restore) => { setOpen(false); if (restore) anchor.current?.focus(); };
  const show = (direction = 1) => {
    if (disabled || anchor.current?.matches(":disabled")) return;
    const index = options.findIndex((option) => option.value === field.current && !option.disabled);
    setActive(index >= 0 ? index : nextEnabledOption(options, direction === 1 ? -1 : 0, direction));
    setOpen(true);
  };
  const choose = (index, restore = true) => {
    if (index >= 0 && options[index] && !options[index].disabled) field.change(options[index].value);
    close(restore);
  };
  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
  useEffect(() => {
    if (!open) return;
    if (!options[active] || options[active].disabled) setActive(nextEnabledOption(options, -1, 1));
    else document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, active, options, listId]);

  function keyDown(event) {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (["ArrowDown", "ArrowUp"].includes(event.key)) {
      event.preventDefault();
      if (!open) show(event.key === "ArrowDown" ? 1 : -1);
      else setActive(nextEnabledOption(options, active, event.key === "ArrowDown" ? 1 : -1));
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault(); setOpen(true);
      setActive(nextEnabledOption(options, event.key === "Home" ? -1 : 0, event.key === "Home" ? 1 : -1));
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault(); if (open) choose(active); else show();
    } else if (event.key === "Tab" && open) choose(active, false);
    else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      const now = Date.now();
      let text = now - search.current.at < 700 ? search.current.text + event.key : event.key;
      if ([...text].every((letter) => letter === text[0])) text = text[0];
      search.current = { text, at: now };
      const index = matchingOption(options, text, open ? active : selected - 1);
      if (!open) show();
      if (index >= 0) setActive(index);
    }
  }

  return <span className={`lg-field lg-select ${className}`}>
    {label && <label id={labelId} htmlFor={controlId} className="lg-field-label">{label}</label>}
    <button {...props} ref={anchor} id={controlId} type="button" form={`${controlId}-trigger-only-${generated}`} disabled={disabled}
      className="lg-field-trigger lg-select-trigger" role="combobox" aria-haspopup="listbox" aria-expanded={open}
      aria-controls={open ? listId : undefined} aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
      aria-labelledby={props["aria-labelledby"] ?? labelId} aria-required={required || undefined}
      aria-invalid={field.invalid || props["aria-invalid"] || undefined} onKeyDown={keyDown}
      onClick={(event) => { onClick?.(event); if (!event.defaultPrevented) { if (open) close(false); else show(); } }}>
      <span className="lg-field-value">{selectedOption?.text ?? placeholder}</span><ChevronDown size={16} aria-hidden="true" />
    </button>
    <input {...field.proxyProps} value={selectedOption?.value ?? ""} name={name} required={required} disabled={disabled} form={form} />
    <FieldPopover anchor={anchor} popupRef={popup} open={open} onClose={close} matchWidth width={240} maxHeight={300}
      id={listId} role="listbox" aria-labelledby={props["aria-labelledby"] ?? labelId ?? controlId} className="lg-select-menu">
      {options.map((option, index) => <div key={`${option.value}-${index}`} id={`${listId}-${index}`} role="option"
        aria-selected={selectedOption?.value === option.value} aria-disabled={option.disabled || undefined}
        className="lg-select-option" data-active={index === active || undefined}
        onMouseDown={(event) => event.preventDefault()} onPointerMove={() => { if (!option.disabled) setActive(index); }}
        onClick={() => { if (!option.disabled) choose(index); }}>
        <span>{option.text}</span>{selectedOption?.value === option.value && <Check size={15} aria-hidden="true" />}
      </div>)}
      {!options.length && <div className="lg-select-empty">Sem opções disponíveis.</div>}
    </FieldPopover>
  </span>;
});
