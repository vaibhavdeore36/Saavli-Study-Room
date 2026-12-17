// nav.js - lets any screen switch tabs without importing app.js (which would be circular).
let impl = () => {};
export const setNav = (f) => { impl = f; };
export const go = (tab, opts) => impl(tab, opts);
