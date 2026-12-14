/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_MAP_STYLE?: string;
  readonly VITE_MAPTILER_KEY?: string;
  readonly VITE_DEM_TILES?: string;
}
