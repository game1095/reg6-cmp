/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_GAS_EMAIL_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
