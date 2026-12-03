/**
 * Every command contributed by the extension. Kept free of `vscode` imports so
 * that the webview bundle and unit tests can share it.
 */
export const CommandIds = {
  openDashboard: 'flutterArchitect.openDashboard',
  initializeArchitecture: 'flutterArchitect.initializeArchitecture',
  createFeature: 'flutterArchitect.createFeature',
  scaffoldFeature: 'flutterArchitect.scaffoldFeature',
  createCubit: 'flutterArchitect.createCubit',
  createBloc: 'flutterArchitect.createBloc',
  createService: 'flutterArchitect.createService',
  createModel: 'flutterArchitect.createModel',
  createWidget: 'flutterArchitect.createWidget',
  createCommonWidget: 'flutterArchitect.createCommonWidget',
  createPage: 'flutterArchitect.createPage',
  registerDependency: 'flutterArchitect.registerDependency',
  generateRouting: 'flutterArchitect.generateRouting',
  analyzeProject: 'flutterArchitect.analyzeProject',
  openSettings: 'flutterArchitect.openSettings',
  refreshProjects: 'flutterArchitect.refreshProjects',
} as const;

export type CommandKey = keyof typeof CommandIds;
export type CommandId = (typeof CommandIds)[CommandKey];

const ALL_COMMAND_IDS: ReadonlySet<string> = new Set(Object.values(CommandIds));

export function isCommandId(value: unknown): value is CommandId {
  return typeof value === 'string' && ALL_COMMAND_IDS.has(value);
}
