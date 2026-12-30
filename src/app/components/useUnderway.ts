import { useState } from "react";

/** Which records have something on its way, such as a delete, for a page where the same can be done to another one meanwhile. */
export function useUnderway() {
  const [ids, setIds] = useState<string[]>([]);
  return {
    has: (id: string) => ids.includes(id),
    during: async (id: string, work: () => Promise<unknown>) => {
      setIds((now) => [...now, id]);
      try {
        await work();
      } finally {
        setIds((now) => now.filter((other) => other !== id));
      }
    },
  };
}
