import type { Sending } from "./useSend";

/** How the last thing done in a part of a page went. */
export default function Outcome({ sending }: { sending: Pick<Sending, "error" | "said"> }) {
  return (
    <>
      {sending.error && <p className="error" role="alert">{sending.error}</p>}
      {/* Always there, so what comes into it is read out. */}
      <p role="status">{sending.said}</p>
    </>
  );
}
