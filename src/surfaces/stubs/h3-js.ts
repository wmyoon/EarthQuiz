// Build-time stand-in for 'h3-js' (aliased in vite.config.ts). three-globe calls it only for its
// hexbin and hexed-polygon layers, which Geofusion doesn't use; the real library is ~200 kB minified.
const unavailable = (name: string) => (): never => {
  throw new Error(`h3-js ${name} is not bundled in Geofusion (see src/surfaces/stubs/h3-js.ts)`);
};

export const latLngToCell = unavailable('latLngToCell');
export const cellToLatLng = unavailable('cellToLatLng');
export const cellToBoundary = unavailable('cellToBoundary');
export const polygonToCells = unavailable('polygonToCells');
