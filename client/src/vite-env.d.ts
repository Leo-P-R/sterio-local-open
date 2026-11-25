/// <reference types="vite/client" />

/** Typage des modules CSS (composants neumorphiques). */
declare module '*.module.css' {
  const classes: { readonly [key: string]: string };
  export default classes;
}

/** Import d’assets image (marque Stério, etc.). */
declare module '*.png' {
  const src: string;
  export default src;
}
