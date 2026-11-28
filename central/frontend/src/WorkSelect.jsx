import { ChevronDown } from "lucide-react";

export function WorkSelect({ children, ...props }) {
  return (
    <span className="work-select">
      <select {...props}>{children}</select>
      <ChevronDown className="work-select-chevron" size={17} aria-hidden="true" />
    </span>
  );
}

export function TaskSelect({ tasks, value, onChange, ...props }) {
  return (
    <WorkSelect name="task" value={value} defaultValue={value === undefined ? "" : undefined}
      onChange={onChange ? (event) => onChange(event.target.value) : undefined} {...props}>
      <option value="" disabled>Seleciona um tipo de trabalho</option>
      {tasks.map((task) => <option key={task.id} value={task.id}>{task.name}</option>)}
    </WorkSelect>
  );
}
