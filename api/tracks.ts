import handler from "../netlify/functions/tracks.js";

// Vercel's way in to the same handler Netlify serves. The addresses are in vercel.json.
export default { fetch: handler };
