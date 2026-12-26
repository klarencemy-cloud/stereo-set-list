interface Props<T> {
  label: string;
  /** `name` is what a screen reader says instead of a `text` that is only short for it. */
  options: { value: T; text: string; name?: string }[];
  value: T;
  /** Null when there is nothing to choose now. */
  onChoose: ((value: T) => void) | null;
  className?: string;
}

/** One of a few options, side by side in stage's controls. */
export default function StageChoice<T extends string | number>({ label, options, value, onChoose, className = "" }: Props<T>) {
  return (
    <div className={`seg ${className}`.trim()} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-label={o.name} aria-pressed={value === o.value} disabled={!onChoose} onClick={() => onChoose?.(o.value)}>
          {o.text}
        </button>
      ))}
    </div>
  );
}
