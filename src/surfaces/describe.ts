// Screen-reader descriptions of a pin or reticle position. Before an answer is submitted they must never
// name the place under it: stepping the reticle until it names the target would give the answer away
// (Gate 1, F1). Coordinates plus land/sea keep the map usable without sight.
import { isPointInsideGeometry } from '../lib/geo';
import { GeoUnitRecord, Point, RegionGeometry } from '../types';

const degrees = (value: number, positive: string, negative: string): string =>
  `${Math.abs(value).toFixed(0)}° ${value >= 0 ? positive : negative}`;

export const formatLatLng = (point: Point): string => `${degrees(point.lat, 'N', 'S')}, ${degrees(point.lng, 'E', 'W')}`;

export const isOnLand = (point: Point, units: GeoUnitRecord[], contextGeometries?: RegionGeometry[]): boolean =>
  units.some((unit) => isPointInsideGeometry(point, unit.geometry)) ||
  Boolean(contextGeometries?.some((geometry) => isPointInsideGeometry(point, geometry)));

/** "12° N, 45° E, on land": position only, no names. */
export const describePosition = (point: Point, units: GeoUnitRecord[], contextGeometries?: RegionGeometry[]): string =>
  `${formatLatLng(point)}, ${isOnLand(point, units, contextGeometries) ? 'on land' : 'at sea'}`;
