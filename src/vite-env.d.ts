/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />
declare const __APP_VERSION__: string;
declare const __UPDATE_REPO__: string;

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
}
