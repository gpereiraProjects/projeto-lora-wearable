import { forwardRef, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { FieldPopover, useFieldValue } from "./FieldPopover.jsx";
import { clampDay, dateValidity, dateValue, dayAllowed, dayLabel, displayDate, monthGrid, monthLabel, shiftDay, shiftMonth, todayKey, validDay } from "../utils/fieldUtils.js";

const weekdays = [["Seg", "segunda-feira"], ["Ter", "terça-feira"], ["Qua", "quarta-feira"], ["Qui", "quinta-feira"], ["Sex", "sexta-feira"], ["Sáb", "sábado"], ["Dom", "domingo"]];

export const DatePickerField = forwardRef(function DatePickerField({
  value, defaultValue = "", onChange, name, id, label, min, max, required, disabled, form,
  type = "date", className = "", ...props
}, ref) {
  const generated = useId(), controlId = id ?? `date-${generated}`;
  const popupId = `${controlId}-calendar`, monthId = `${controlId}-month`, helpId = `${controlId}-help`;
  const anchor = useRef(null), popup = useRef(null);
  const focusOnOpen = useRef(false);
  const focusDay = () => {
    const target = popup.current?.querySelector(`[data-day="${focused}"]`);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest" });
  };
  useImperativeHandle(ref, () => anchor.current);
  const dateTime = type === "datetime-local";
  const field = useFieldValue({ value, defaultValue, onChange, anchor, validity: (current) => dateValidity(current, min, max, dateTime) });
  const selected = field.current.slice(0, 10), today = todayKey();
  const [open, setOpen] = useState(false), [focused, setFocused] = useState(today), [month, setMonth] = useState(today.slice(0, 7));
  const [time, setTime] = useState("00:00");
  const close = (restore) => { setOpen(false); if (restore) anchor.current?.focus(); };
  const show = () => {
    if (disabled || anchor.current?.matches(":disabled")) return;
    const day = clampDay(validDay(selected) ? selected : today, min, max);
    focusOnOpen.current = true;
    setFocused(day); setMonth(day.slice(0, 7)); setTime(field.current.slice(11, 16) || "00:00"); setOpen(true);
  };
  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
  useLayoutEffect(() => {
    if (open && !focusOnOpen.current) focusDay();
  }, [open, focused, month]);
  const choose = (day, restore = true) => {
    const next = dateValue(day, time, min, max, dateTime);
    if (next == null) return;
    field.change(next); close(restore);
  };
  const moveFocus = (day) => { day = clampDay(day, min, max); setFocused(day); setMonth(day.slice(0, 7)); };
  const moveMonth = (amount) => {
    const day = clampDay(shiftMonth(`${month}-01`, amount), min, max);
    setFocused(day); setMonth(day.slice(0, 7));
  };
  function dayKey(event, day) {
    const grid = monthGrid(day.slice(0, 7));
    const column = grid.indexOf(day) % 7;
    let next;
    if (event.key === "ArrowRight") next = shiftDay(day, 1);
    if (event.key === "ArrowLeft") next = shiftDay(day, -1);
    if (event.key === "ArrowDown") next = shiftDay(day, 7);
    if (event.key === "ArrowUp") next = shiftDay(day, -7);
    if (event.key === "Home") next = shiftDay(day, -column);
    if (event.key === "End") next = shiftDay(day, 6 - column);
    if (event.key === "PageUp") next = shiftMonth(day, event.shiftKey ? -12 : -1);
    if (event.key === "PageDown") next = shiftMonth(day, event.shiftKey ? 12 : 1);
    if (next) { event.preventDefault(); moveFocus(next); }
  }
  const dates = monthGrid(month);
  const previousMonth = shiftMonth(`${month}-01`, -1), nextMonth = shiftMonth(`${month}-01`, 1);
  const previousDisabled = Boolean(min && shiftDay(`${month}-01`, -1) < min.slice(0, 10));
  const nextDisabled = Boolean(max && nextMonth > max.slice(0, 10));
  const visible = displayDate(field.current, dateTime);
  return <span className={`lg-field lg-date-field ${className}`}>
    {label && <label id={`${controlId}-label`} htmlFor={controlId} className="lg-field-label">{label}</label>}
    <button {...props} ref={anchor} id={controlId} type="button" form={`${controlId}-trigger-only-${generated}`} disabled={disabled}
      className="lg-field-trigger lg-date-trigger" aria-haspopup="dialog" aria-expanded={open}
      aria-controls={open ? popupId : undefined}
      aria-label={props["aria-label"] ? `${props["aria-label"]}: ${visible || "sem data"}` : undefined}
      aria-labelledby={props["aria-labelledby"] ? `${props["aria-labelledby"]} ${controlId}-display` : label ? `${controlId}-label ${controlId}-display` : undefined}
      aria-describedby={[props["aria-describedby"], helpId].filter(Boolean).join(" ")}
      aria-invalid={field.invalid || props["aria-invalid"] || undefined}
      onClick={() => { if (open) close(false); else show(); }}
      onKeyDown={(event) => { if (event.key === "ArrowDown") { event.preventDefault(); show(); } }}>
      <span id={`${controlId}-display`} className="lg-field-value" data-placeholder={!visible || undefined}>{visible || (dateTime ? "dd/mm/aaaa hh:mm" : "dd/mm/aaaa")}</span>
      <CalendarDays size={17} aria-hidden="true" />
    </button>
    <span id={helpId} className="lg-field-sr">{required ? "Campo obrigatório. " : ""}{dateTime ? "Formato dia/mês/ano e hora local." : "Formato dia/mês/ano."} Abre o calendário para escolher uma data.</span>
    <input {...field.proxyProps} name={name} required={required} disabled={disabled} form={form} />
    <FieldPopover anchor={anchor} popupRef={popup} open={open} onClose={close} width={320} maxHeight={dateTime ? 470 : 410}
      onReady={() => { if (focusOnOpen.current) { focusOnOpen.current = false; focusDay(); } }}
      id={popupId} role="dialog" aria-label={label ? `Escolher data: ${label}` : "Escolher data"} className="lg-calendar">
      <div className="lg-calendar-heading">
        <button type="button" className="lg-calendar-navigation" aria-label="Mês anterior" disabled={previousDisabled || previousMonth.startsWith("0000")} onClick={() => moveMonth(-1)}><ChevronLeft size={18} aria-hidden="true" /></button>
        <h2 id={monthId} aria-live="polite">{monthLabel(month)}</h2>
        <button type="button" className="lg-calendar-navigation" aria-label="Mês seguinte" disabled={nextDisabled || nextMonth.length > 10} onClick={() => moveMonth(1)}><ChevronRight size={18} aria-hidden="true" /></button>
      </div>
      <div role="grid" aria-labelledby={monthId} className="lg-calendar-grid">
        <div role="row" className="lg-calendar-week">
          {weekdays.map(([short, full]) => <span role="columnheader" aria-label={full} key={short}>{short}</span>)}
        </div>
        {Array.from({ length: 6 }, (_, row) => <div role="row" className="lg-calendar-week" key={row}>
          {dates.slice(row * 7, row * 7 + 7).map((day) => <span role="gridcell" key={day} aria-selected={(dateTime ? focused : selected) === day}>
            <button type="button" className="lg-calendar-day" data-day={day} data-outside={day.slice(0, 7) !== month || undefined}
              aria-label={dayLabel(day)} aria-current={day === today ? "date" : undefined}
              disabled={!dayAllowed(day, min, max)} tabIndex={day === focused ? 0 : -1}
              onFocus={() => setFocused(day)} onKeyDown={(event) => dayKey(event, day)} onClick={() => { if (dateTime) moveFocus(day); else choose(day); }}>{Number(day.slice(8, 10))}</button>
          </span>)}
        </div>)}
      </div>
      {dateTime && <label className="lg-calendar-time">Hora local (hh:mm)
        <input type="text" inputMode="numeric" value={time} maxLength={5} placeholder="hh:mm" aria-invalid={!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)}
          onChange={(event) => setTime(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); choose(focused); } }} />
        <button type="button" className="lg-calendar-action" disabled={!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)} onClick={() => choose(focused)}>Confirmar data e hora</button>
      </label>}
      <div className="lg-calendar-footer">
        <button type="button" className="lg-calendar-action" disabled={!dayAllowed(today, min, max)} onClick={() => choose(today)}>Hoje</button>
        <button type="button" className="lg-calendar-action" onClick={() => { field.change(""); close(true); }}>Limpar</button>
      </div>
    </FieldPopover>
  </span>;
});
