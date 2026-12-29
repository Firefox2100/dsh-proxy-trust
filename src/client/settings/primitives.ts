// The only file that names the host's client UI package.
//
// DSH ships these components as a dynamically loaded client plugin, so the
// `/client` entry is the documented specifier (it is also what the browser
// module table keys on). The bundler is told this module comes from the shell
// (`tsdown.config.ts`, `SHELL_MODULES`), and the plugin's declared client
// dependencies order that shell entry before this one.
//
// Replacing these controls with the plugin's own reaches the official
// guidance but also replaces `SettingsFormModel`: staging, dirty tracking,
// override detection, revision-fenced save and the failure state are logic,
// not view. Keep the imports here when swapping the view.
export {
  SegmentedControl,
  SettingsForm,
  SettingsFormModel,
  SettingsValueField,
  Switch,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
export type {
  SegmentedControlOption,
  SettingsFieldSpec,
  SettingsFieldState,
  SettingsFormActions,
  SettingsFormScope,
  SettingsFormShell,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
