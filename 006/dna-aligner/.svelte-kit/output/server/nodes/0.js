

export const index = 0;
let component_cache;
export const component = async () => component_cache ??= (await import('../entries/pages/_layout.svelte.js')).default;
export const universal = {
  "ssr": false,
  "prerender": true
};
export const universal_id = "src/routes/+layout.ts";
export const imports = ["_app/immutable/nodes/0.CrcANsoL.js","_app/immutable/chunks/CQMdsHh1.js","_app/immutable/chunks/D2tLJygL.js","_app/immutable/chunks/Bpp0RDg4.js","_app/immutable/chunks/CVqs8zgC.js","_app/immutable/chunks/X7mQGIFD.js","_app/immutable/chunks/HVfrZCm6.js","_app/immutable/chunks/Dx77zWj3.js","_app/immutable/chunks/Dvtk9MjO.js","_app/immutable/chunks/C1yl1URY.js"];
export const stylesheets = [];
export const fonts = [];
