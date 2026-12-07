/// <reference types="vite/client" />
declare module '*.css';
declare module '*.glb?url' {
  const src: string;
  export default src;
}
