import { CommandIds, type CommandId, type CommandKey } from '../../commands/commandIds';
import type { MessageKey } from '../../localization/en';
import type { SectionId } from './sections';

export type CapabilityStatus = 'available' | 'planned';

/**
 * Commercial tier of a capability. Everything is free today; future Pro
 * capabilities are declared here so the UI and commands can gate them in one
 * place, without any licence check in the free version.
 */
export type CapabilityTier = 'free' | 'pro';

export interface Capability {
  /** Command that triggers the capability. */
  readonly command: CommandId;
  /** Dashboard section that hosts the capability. */
  readonly section: SectionId;
  readonly titleKey: MessageKey;
  readonly descriptionKey: MessageKey;
  readonly status: CapabilityStatus;
  readonly tier: CapabilityTier;
}

function capability(
  key: Exclude<CommandKey, 'refreshProjects'>,
  section: SectionId,
  status: CapabilityStatus,
): Capability {
  return {
    command: CommandIds[key],
    section,
    titleKey: `capability.${key}.title`,
    descriptionKey: `capability.${key}.description`,
    status,
    tier: 'free',
  };
}

/**
 * Single declaration of what the extension can do. Commands, the dashboard and
 * the quick actions view all read from here, so a capability becomes available
 * everywhere by flipping its status once it is implemented.
 */
export const CAPABILITIES: readonly Capability[] = [
  capability('openDashboard', 'overview', 'available'),
  capability('initializeArchitecture', 'architecture', 'available'),
  capability('createFeature', 'features', 'available'),
  capability('scaffoldFeature', 'features', 'available'),
  capability('createCubit', 'generators', 'available'),
  capability('createBloc', 'generators', 'available'),
  capability('createService', 'generators', 'available'),
  capability('createModel', 'generators', 'available'),
  capability('createWidget', 'generators', 'available'),
  capability('createCommonWidget', 'generators', 'available'),
  capability('createPage', 'generators', 'available'),
  capability('registerDependency', 'generators', 'available'),
  capability('generateRouting', 'generators', 'available'),
  capability('analyzeProject', 'analysis', 'available'),
  capability('openSettings', 'settings', 'available'),
];

export function findCapability(command: CommandId): Capability | undefined {
  return CAPABILITIES.find((c) => c.command === command);
}

export function capabilitiesInSection(section: SectionId): Capability[] {
  return CAPABILITIES.filter((c) => c.section === section);
}
