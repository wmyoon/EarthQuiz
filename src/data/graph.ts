// Border graph (public/data/*-graph.json): land borders computed from shared outline edges, plus
// manual bridge and tunnel links. Context land (disputed or non-quizzable territory) is a node so that
// routes are not falsely blocked, but it is never asked about, named as a neighbour, or given a side.
import { GeoScope } from '../types';
import { dataUrl } from './globe';

export type EdgeKind = 'land' | 'bridge' | 'tunnel';
export type GraphEdge = { a: string; b: string; kind: EdgeKind; borderKm?: number; via?: string; source?: string };
export type GraphFile = {
  scope: GeoScope;
  version: number;
  generatedAt: string;
  source: string;
  nodes: Array<{ id: string; kind: 'unit' | 'context' }>;
  edges: GraphEdge[];
};

export type BorderGraph = {
  scope: GeoScope;
  isContext: (id: string) => boolean;
  /** Every neighbour, context nodes included (for routing). */
  neighbours: (id: string) => GraphEdge[];
};

export const buildGraph = (file: GraphFile): BorderGraph => {
  const context = new Set(file.nodes.filter((node) => node.kind === 'context').map((node) => node.id));
  const adjacency = new Map<string, GraphEdge[]>();
  for (const edge of file.edges) {
    for (const [from, to] of [
      [edge.a, edge.b],
      [edge.b, edge.a],
    ]) {
      if (!adjacency.has(from)) adjacency.set(from, []);
      adjacency.get(from)!.push({ ...edge, a: from, b: to });
    }
  }
  return {
    scope: file.scope,
    isContext: (id) => context.has(id),
    neighbours: (id) => adjacency.get(id) ?? [],
  };
};

/**
 * Every shortest route (fewest crossings) from `from` to `to`, as lists of the places in between.
 * Context land may be crossed but is left out of the lists, because a player is never asked to name it.
 * Returns [] when no overland route exists (islands, or across water with no bridge or tunnel).
 */
export const shortestRoutes = (graph: BorderGraph, from: string, to: string, limit = 50): string[][] => {
  if (from === to) return [[]];
  const distance = new Map<string, number>([[from, 0]]);
  const parents = new Map<string, string[]>();
  let frontier = [from];
  while (frontier.length && !distance.has(to)) {
    const next: string[] = [];
    for (const node of frontier) {
      for (const edge of graph.neighbours(node)) {
        const d = distance.get(node)! + 1;
        if (!distance.has(edge.b)) {
          distance.set(edge.b, d);
          parents.set(edge.b, [node]);
          next.push(edge.b);
        } else if (distance.get(edge.b) === d) {
          parents.get(edge.b)!.push(node);
        }
      }
    }
    frontier = next;
  }
  if (!distance.has(to)) return [];
  const routes: string[][] = [];
  const walk = (node: string, tail: string[]): void => {
    if (routes.length >= limit) return;
    if (node === from) {
      routes.push(tail.filter((id) => !graph.isContext(id)));
      return;
    }
    for (const parent of parents.get(node) ?? []) walk(parent, node === to ? tail : [node, ...tail]);
  };
  walk(to, []);
  return routes;
};

export const loadGraph = async (scope: GeoScope): Promise<BorderGraph> => {
  const response = await fetch(dataUrl(scope, 'graph'));
  if (!response.ok) {
    throw new Error(`Could not load the ${scope} border graph`);
  }
  return buildGraph((await response.json()) as GraphFile);
};
