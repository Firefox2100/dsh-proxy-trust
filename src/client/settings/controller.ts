import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import {
  SettingsFormModel,
  type SettingsFieldState,
  type SettingsFormActions,
  type SettingsFormScope,
  type SettingsFormShell,
} from './primitives.ts'
import { EXPOSURE_GLOBAL, type ProxyTrustExposure } from '../../shared/access.ts'
import {
  accessModeField,
  listenAddressField,
  listenAllowField,
  listenPortField,
  proxyHeaderField,
  proxyValueField,
  switchField,
  type ProxyTrustSettings,
} from './fields.ts'

export interface ProxyTrustSettingsState extends SettingsFormShell {
  accessMode: SettingsFieldState
  proxyHeader: SettingsFieldState
  proxyValue: SettingsFieldState
  crossSiteNavigation: SettingsFieldState
  ownsHost: SettingsFieldState
  listenEnabled: SettingsFieldState
  listenAddress: SettingsFieldState
  listenPort: SettingsFieldState
  listenAllow: SettingsFieldState
  /** Whether the host says this instance can be reached from another address. */
  offLoopback: boolean
  /** Whether, as staged, anyone who can reach the instance is admitted as the owner. */
  exposed: boolean
}

export interface ProxyTrustSettingsFace extends SettingsFormActions {
  hooks: {
    /** Bound by the renderer as `useProxyTrustSettings`. */
    proxyTrustSettings: SnapshotStore<ProxyTrustSettingsState>
  }
}

/** Reads what the host placed on the page; absent when the host has no index row here. */
function offLoopbackOnPage(): boolean {
  const exposure = (globalThis as Record<string, unknown>)[EXPOSURE_GLOBAL] as Partial<ProxyTrustExposure> | undefined
  return exposure?.offLoopback === true
}

/** Stages the remote-access form over the host plugin's configuration entry. */
export class ProxyTrustSettingsController {
  private readonly form: SettingsFormModel<ProxyTrustSettings>
  private readonly store: SnapshotStore<ProxyTrustSettingsState>

  constructor(scope: SettingsFormScope<ProxyTrustSettings>) {
    this.form = new SettingsFormModel(scope, [
      accessModeField('accessMode'),
      proxyHeaderField('proxyHeader'),
      proxyValueField('proxyValue'),
      switchField('crossSiteNavigation'),
      switchField('ownsHost'),
      switchField('listenEnabled'),
      listenAddressField,
      listenPortField,
      listenAllowField,
    ])
    this.store = this.form.bind(() => {
      const accessMode = this.form.field('accessMode')
      return {
        ...this.form.shell(),
        accessMode,
        proxyHeader: this.form.field('proxyHeader'),
        proxyValue: this.form.field('proxyValue'),
        crossSiteNavigation: this.form.field('crossSiteNavigation'),
        ownsHost: this.form.field('ownsHost'),
        listenEnabled: this.form.field('listenEnabled'),
        listenAddress: this.form.field('listenAddress'),
        listenPort: this.form.field('listenPort'),
        listenAllow: this.form.field('listenAllow'),
        offLoopback: offLoopbackOnPage(),
        exposed: accessMode.text !== 'native',
      }
    })
  }

  inject(): ProxyTrustSettingsFace {
    return { hooks: { proxyTrustSettings: this.store }, ...this.form.actions() }
  }

  dispose(): void {
    this.form.dispose()
  }
}
