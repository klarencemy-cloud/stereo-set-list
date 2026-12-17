/**
 * Transpose −/+ for the song's tool row, with the key it is in now. Saves the band key, so it changes the key for
 * the whole band (the song page says so under the row).
 */
export default function TransposeControl({
  bandKey,
  onChange,
  busy = false,
}: {
  bandKey: string;
  onChange: (semitones: number) => void;
  busy?: boolean;
}) {
  return (
    <div className="tool-group transpose-row" role="group" aria-label="Transpose" aria-busy={busy}>
      <button type="button" disabled={busy} aria-label="Transpose down" onClick={() => onChange(-1)}>{"−"}</button>
      <span className="transpose-label">
        Transpose <span className="transpose-key" aria-live="polite">{bandKey}</span>
      </span>
      <button type="button" disabled={busy} aria-label="Transpose up" onClick={() => onChange(1)}>+</button>
    </div>
  );
}
