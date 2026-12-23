/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** The site's new web address, with no slash at the end. Set only on the old one, which then shows NewAddressNotice. */
  readonly VITE_NEW_ADDRESS?: string;
}
