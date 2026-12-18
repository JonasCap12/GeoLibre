/**
 * Whether the material-sources screen is open. A tiny external store like
 * `network-dashboard-screen.ts`: the menu and the command palette open it, and
 * the screen component (mounted beside the shell in `App`) subscribes.
 *
 * While open, `data-material-sources` on the document element lets `index.css`
 * pin the map area between the screen's two panels.
 */

/** Document-element attribute the screen CSS keys on: "list" or "detail" (which panel phones show). */
export const MATERIAL_SOURCES_ATTRIBUTE = "data-material-sources";

import { closeNetworkDashboard } from "./network-dashboard-screen";

let open = false;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of [...listeners]) listener();
}

export function openMaterialSources(): void {
  if (open) return;
  // One full-screen view at a time: the road network dashboard pins the same map.
  closeNetworkDashboard();
  open = true;
  emit();
}

export function closeMaterialSources(): void {
  if (!open) return;
  open = false;
  emit();
}

export function isMaterialSourcesOpen(): boolean {
  return open;
}

export function subscribeMaterialSources(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
