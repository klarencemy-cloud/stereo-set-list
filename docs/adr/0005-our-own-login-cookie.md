# The site keeps people logged in with its own cookie

Supabase Auth checks who someone is: it holds the passwords, sends the emails and handles Google. From there the site takes over. Once Supabase has said yes, our function makes a random login token, stores only its hash, and sets it as a cookie the page can't read. The reason is photos and recordings. `<img>` and `<audio>` load them, and those can send a cookie but not a login header. A cookie of our own also needs one lookup per request, and deleting its record ends that login at once.

## Considered options

- **Supabase's own login in the browser.** This is the usual way, but photos and recordings couldn't send it. Its tokens also last about an hour, so a page loading ten photos at once could try to renew ten times.
- **Holding passwords ourselves.** This was rejected: storing passwords, sending emails and talking to Google are the parts most costly to get wrong.

## Consequences

- The browser never talks to Supabase. Only the functions do, with the secret key.
- The cookie lasts 400 days. Once a login is 30 days old, using the site starts those 400 days again, so someone who keeps using the site stays logged in.
- A cookie is sent with every request, whoever caused it. So changes coming from another site are refused.
- Logging in needs the Supabase settings everywhere, also on a computer that stores its songs in Blobs.
- Previews and the live site share one Supabase Auth. An account works on both, but its HQs don't, and deleting the account on one deletes the login for both.
- Supabase can lose an account that the site still has, as when it is deleted on a preview or in Supabase's dashboard. The next login with that email then comes with a new Supabase id. If Supabase says the old one is gone, the person keeps their record, HQs and roles: the site's own id for them never changes, and the new Supabase id is kept beside it as `supabaseId`. So deleting someone in Supabase doesn't keep them out of an HQ; removing them from the HQ does.
- An email address is what gives a lost account back, so "Confirm email" must stay on in Supabase: without it, anyone could sign up with a lost account's address and get its HQs.
