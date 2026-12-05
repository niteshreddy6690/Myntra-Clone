import { useMemo, useState } from "react";
import { z } from "zod";

// Holds form values and runs a zod schema on submit. Errors are keyed by field path ("price", "images").
export const useZodForm = (schema, initial) => {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});
  const [touched, setTouched] = useState(false);

  const check = (next) => {
    const result = schema.safeParse(next);
    if (result.success) return { data: result.data, errors: {} };
    const map = {};
    result.error.issues.forEach((issue) => {
      const key = issue.path.join(".") || "_form";
      if (!map[key]) map[key] = issue.message;
    });
    return { data: null, errors: map };
  };

  const set = (field, value) => setValues((prev) => {
    const next = { ...prev, [field]: value };
    // After the first submit, errors update as the user types.
    if (touched) setErrors(check(next).errors);
    return next;
  });

  const submit = (onValid) => async (event) => {
    event?.preventDefault();
    setTouched(true);
    const { data, errors: found } = check(values);
    setErrors(found);
    if (data) await onValid(data);
    else document.querySelector("[aria-invalid='true']")?.focus();
  };

  const reset = (next = initial) => { setValues(next); setErrors({}); setTouched(false); };

  const bind = (field, { transform } = {}) => ({
    id: `f-${field}`,
    name: field,
    value: values[field] ?? "",
    "aria-invalid": errors[field] ? "true" : undefined,
    "aria-describedby": errors[field] ? `f-${field}-error` : undefined,
    onChange: (e) => set(field, transform ? transform(e.target.value) : e.target.value),
  });

  return { values, errors, set, submit, reset, bind, setValues };
};

export const FormField = ({ label, field, errors, hint, children, optional }) => (
  <div className={`field${errors?.[field] ? " field-invalid" : ""}`}>
    <label htmlFor={`f-${field}`}>
      {label}
      {optional ? <span className="optional"> (optional)</span> : null}
    </label>
    {children}
    {errors?.[field] ? <small className="field-error" id={`f-${field}-error`}>{errors[field]}</small>
      : hint ? <small className="hint">{hint}</small> : null}
  </div>
);

// Shared zod pieces. Numeric inputs arrive as strings, so they are coerced here.
export const zText = (label, max = 200) => z.string().trim().min(1, `${label} is required`).max(max, `${label} is too long (max ${max})`);
export const zMoney = (label) => z.coerce.number({ invalid_type_error: `${label} must be a number` })
  .positive(`${label} must be more than 0`).max(10000000, `${label} is too large`);
export const zOptionalMoney = z.union([z.literal(""), z.coerce.number().min(0, "Can't be negative")]);
export const zObjectId = (message) => z.string().regex(/^[a-f0-9]{24}$/i, message);

// "men > topwear > tshirts" options from the category tree; leaf marks categories with no children.
export const flattenCategories = (nodes, trail = []) => (nodes || []).flatMap((node) => {
  const path = [...trail, node.name];
  return [
    { id: node._id, name: node.name, label: path.join(" › "), depth: trail.length, leaf: !(node.children || []).length },
    ...flattenCategories(node.children, path),
  ];
});

// Type-to-filter list for picking one or many items. Native inputs and buttons, so it works by keyboard.
export const PickList = ({ id, options, value, onChange, multiple, placeholder = "Type to filter", invalid, emptyText }) => {
  const [query, setQuery] = useState("");
  const selected = multiple ? value || [] : value ? [value] : [];
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options).slice(0, 80);
  }, [options, query]);
  const toggle = (optionId) => {
    if (!multiple) return onChange(optionId === value ? "" : optionId);
    return onChange(selected.includes(optionId) ? selected.filter((v) => v !== optionId) : [...selected, optionId]);
  };
  const labelOf = (optionId) => options.find((o) => o.id === optionId)?.label || (options.length ? optionId : "Loading...");
  return (
    <div className={`picklist${invalid ? " invalid" : ""}`}>
      {selected.length ? (
        <div className="picked">
          {selected.map((optionId) => (
            <button key={optionId} type="button" className="picked-item" onClick={() => toggle(optionId)}
              aria-label={`Remove ${labelOf(optionId)}`}>
              {labelOf(optionId)} <span aria-hidden="true">×</span>
            </button>
          ))}
        </div>
      ) : null}
      <input id={id} className="input" placeholder={placeholder} value={query} aria-invalid={invalid ? "true" : undefined}
        onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
      <ul className="picklist-options" aria-label="Options">
        {filtered.length ? filtered.map((o) => (
          <li key={o.id}>
            <button type="button" className={selected.includes(o.id) ? "on" : ""} aria-pressed={selected.includes(o.id)}
              onClick={() => toggle(o.id)} style={o.depth ? { paddingLeft: 10 + o.depth * 14 } : undefined}>
              <span>{o.label}</span>
              {o.meta ? <span className="hint" style={{ margin: 0 }}>{o.meta}</span> : null}
            </button>
          </li>
        )) : <li className="hint" style={{ padding: "8px 10px" }}>{emptyText || "Nothing matches"}</li>}
      </ul>
    </div>
  );
};

export const toMinorSafe = (value) => Math.round(Number(value) * 100);
export const fromMinorText = (minor) => (minor === undefined || minor === null ? "" : String(minor / 100));
// Date to the value a datetime-local input expects, in local time.
export const toLocalInput = (date) => (date
  ? new Date(new Date(date).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");
