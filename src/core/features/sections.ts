export const SECTION_IDS = [
  'overview',
  'architecture',
  'features',
  'generators',
  'templates',
  'analysis',
  'settings',
  'documentation',
] as const;

export type SectionId = (typeof SECTION_IDS)[number];

export function isSectionId(value: unknown): value is SectionId {
  return typeof value === 'string' && (SECTION_IDS as readonly string[]).includes(value);
}
