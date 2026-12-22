/**
 * What is wrong with one box of a form: read out as it appears, and again whenever its box is reached, which names it
 * with aria-describedby={id}.
 */
export default function FieldError({ id, children }: { id: string; children: string }) {
  return (
    <p id={id} role="alert" className="error">
      {children}
    </p>
  );
}
