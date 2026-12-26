import { useState } from "react";

/** Which records have a delete on its way, for a page where another one can be opened or deleted meanwhile. */
export function useDeleting() {
  const [ids, setIds] = useState<string[]>([]);
  return {
    anyDeleting: ids.length > 0,
    isDeleting: (id: string) => ids.includes(id),
    whileDeleting: async (id: string, work: () => Promise<void>) => {
      setIds((now) => [...now, id]);
      try {
        await work();
      } finally {
        setIds((now) => now.filter((other) => other !== id));
      }
    },
  };
}
