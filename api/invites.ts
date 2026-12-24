import handler from "../netlify/functions/invites.js";

// Vercel's way in to the same handler Netlify serves. The addresses are in vercel.json.
export default { fetch: handler };
