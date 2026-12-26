import { useState } from "react";

/** Which records have a delete on its way, for a page where another one can be opened or deleted meanwhile. */
export function useDeleting() {
  const [ids, setIds] = useState<string[]>([]);
  return {
    deletingCount: ids.length,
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
