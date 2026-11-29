import { buildBackground } from "./background.ts";
import { buildHistory } from "./history.ts";
import { buildPersonas } from "./personas.ts";
import { createRng } from "./random.ts";

const SEED = 20261202;

/**
 * The whole dataset, pure and reproducible. Independent streams per section, so editing
 * history cannot change which background pickups were missed.
 */
export function buildDataset() {
  const personas = buildPersonas();
  const background = buildBackground(createRng(SEED));
  return { personas, background, history: buildHistory(background, createRng(SEED + 1)) };
}
