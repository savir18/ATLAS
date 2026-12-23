import raw from './definitions.json';
import type { Definition } from './rules';

export const DEFINITIONS = raw as unknown as Definition[];
export { evaluate, type Definition, type Result, type Snapshot } from './rules';
