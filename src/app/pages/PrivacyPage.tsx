import { RESTORE_TIME } from "../../shared/hq";
import { usePageTitle } from "../components/usePageTitle";
import { CONTACT_EMAIL, SITE_NAME } from "../config";

/**
 * What the site keeps about people. Google login needs it at this address. It must stay true: a change to what is
 * stored, who can see it, how long it stays or which services are used changes this too, with its date.
 */
export default function PrivacyPage() {
  usePageTitle("Privacy");
  return (
    <main className="page privacy-page">
      <header>
        <div>
          <h1>Privacy</h1>
          <p className="muted">Last changed on 24 December 2026</p>
        </div>
        <p className="privacy-intro">
          {SITE_NAME} is where a band keeps its songs and gigs. We keep only what that needs. There are no ads, we don't follow what you do on
          other sites, and we never sell what you give us.
        </p>
      </header>

      <section>
        <h2>What we keep</h2>
        <ul>
          <li><b>Your account:</b> your email address, your display name and which HQs you're in. If you use a password, it's kept scrambled, so nobody can read it.</li>
          <li><b>From Google, if you log in with it:</b> your name, your email address and a link to your Google profile picture. We use them only to log you in and to suggest a display name. We don't use the picture.</li>
          <li><b>What your band adds:</b> songs, lyrics and chords, gigs, setlist notes, band recordings and photos.</li>
          <li><b>Your visits:</b> the services that run the site see your IP address, as with any site. We use it to stop people guessing passwords.</li>
        </ul>
      </section>

      <section>
        <h2>Who can see it</h2>
        <ul>
          <li><b>Your email address:</b> never your bandmates. They see your display name.</li>
          <li><b>Your band's songs and gigs:</b> only the members of your HQ.</li>
          <li><b>An invite:</b> whoever has its link or code sees the HQ's name and photo, how many members it has, and the display name of who made it.</li>
          <li><b>Us:</b> the person who runs {SITE_NAME} can reach what is stored, and looks only to fix a problem or when you ask for help.</li>
        </ul>
      </section>

      <section>
        <h2>On your phone</h2>
        <ul>
          <li>One cookie keeps you logged in, and another lasts a few minutes while you log in with Google. Neither is for ads.</li>
          <li>Stage notes, settings and what you save for offline stay on your phone. Logging out removes the saved songs, gigs and band recordings.</li>
          <li>The tuner listens through the microphone only while it's on. The sound never leaves your phone.</li>
        </ul>
      </section>

      <section>
        <h2>Services we use</h2>
        <ul>
          <li><b>Supabase</b> stores the accounts and what bands add, in Singapore.</li>
          <li><b>Vercel</b> runs the site.</li>
          <li><b>Gmail</b> sends the emails for signing up and for a new password.</li>
          <li><b>Google</b> logs you in, if you choose it.</li>
          <li><b>Spotify and YouTube</b> players on a song come from them, and their own privacy rules apply there.</li>
          <li><b>Ultimate Guitar, Spotify and YouTube</b> are also asked by our server about a link you paste, to fill in the song. Nothing about you is sent to them.</li>
        </ul>
      </section>

      <section>
        <h2>Deleting it</h2>
        <ul>
          <li><b>Your account:</b> open Account and tap Delete account. Your email address, name and logins are deleted right away. If you own an HQ, hand it over or delete it first.</li>
          <li><b>What you added to an HQ</b> stays with the band, without your name on it.</li>
          <li><b>An HQ:</b> its owner or an admin can delete it. It can be brought back for {RESTORE_TIME}. After that, everything in it is deleted for good.</li>
          <li>Backups made before then, and emails we already sent you, can still hold a copy. Write to us if you want those removed too.</li>
        </ul>
      </section>

      <section>
        <h2>Questions</h2>
        <p>
          Write to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>, also if you can't log in and want your account deleted.
        </p>
      </section>
    </main>
  );
}
