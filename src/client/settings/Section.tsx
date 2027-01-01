import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { SegmentedControl, SettingsForm, SettingsValueField, Switch } from './primitives.ts'
import type { SettingsFieldState } from './primitives.ts'
import type { ProxyTrustSettingsFace, ProxyTrustSettingsState } from './controller.ts'
import type { SettingsLocaleKey } from './locales.ts'
import { formLabels } from './locales.ts'
import css from './Section.module.css'

/**
 * The remote-access section: the page identity and leave action the settings
 * shell supplies, this plugin's copy, and the face its registration injects.
 */
export type ProxyTrustSectionProps =
  & PropsRuntime<'settings.section'>
  & PropsLocale<'proxyTrust.settings'>
  & InjectFace<ProxyTrustSettingsFace>

/**
 * Render the remote-access section.
 * @param props - the section's translation, state binding, and form actions.
 * @returns the section element.
 */
export function ProxyTrustSection(props: ProxyTrustSectionProps) {
  const { t } = props
  const state = props.useProxyTrustSettings(current => current)
  const enabled = state.accessMode.text !== 'native'
  const ownListen = state.listenEnabled.text === 'true'

  const field = (
    name: keyof ProxyTrustSettingsState,
    label: SettingsLocaleKey,
    hint: SettingsLocaleKey,
    placeholder: SettingsLocaleKey,
    numeric = false,
    disabled = false,
  ) => {
    const value = state[name] as SettingsFieldState
    return (
      <SettingsValueField
        id={`proxy-trust-${name}`}
        label={t(label)}
        hint={t(hint)}
        placeholder={t(placeholder)}
        numeric={numeric}
        text={value.text}
        overridden={value.overridden}
        invalid={value.invalid}
        overriddenLabel={t('overridden')}
        resetLabel={t('reset')}
        invalidLabel={t('invalid')}
        disabled={disabled || !state.writable || !state.available}
        onEdit={(text) => { props.edit(name, text) }}
        onReset={() => { props.resetField(name) }}
      />
    )
  }

  const toggle = (name: keyof ProxyTrustSettingsState, label: SettingsLocaleKey, hint: SettingsLocaleKey) => {
    const value = state[name] as SettingsFieldState
    return (
      <div className={css.row}>
        <div className={css.rowText}>
          <span className={css.rowLabel}>{t(label)}</span>
          <span className={css.rowHint}>{t(hint)}</span>
        </div>
        <div className={css.rowSwitch}>
          <Switch
            checked={value.text === 'true'}
            disabled={!state.writable || !state.available}
            onChange={(next) => { props.edit(name, next ? 'true' : 'false') }}
            label={t(label)}
          />
        </div>
      </div>
    )
  }

  return (
    <div className={css.section} data-testid="proxy-trust-section">
      <div className={css.header}>
        <h2 className={css.title}>{t('title')}</h2>
        <p className={css.intro}>{t('description')}</p>
      </div>

      {state.exposed
        ? (
          <div className={css.warning} role="alert" data-testid="proxy-trust-warning">
            <span className={css.warningTitle}>{t('warningTitle')}</span>
            <span>{t('warningBody')}</span>
          </div>
        )
        : null}

      <SettingsForm
        labels={formLabels(t)}
        state={state}
        onSave={props.save}
        onDiscard={props.discard}
      >
        <div className={css.group} data-testid="proxy-trust-access">
          <h3 className={css.heading}>{t('accessTitle')}</h3>
          <SegmentedControl
            id="proxy-trust-access-mode"
            value={state.accessMode.text}
            options={[
              { value: 'native', label: t('modeNative'), title: t('modeNativeHint') },
              { value: 'proxy', label: t('modeProxy'), title: t('modeProxyHint') },
              { value: 'open', label: t('modeOpen'), title: t('modeOpenHint') },
            ]}
            label={t('accessMode')}
            disabled={!state.writable || !state.available}
            onChange={(next) => { props.edit('accessMode', next) }}
          />
          <p className={css.rowHint}>
            {t('accessModeHint')}
          </p>
          <p className={css.rowHint} data-testid="proxy-trust-reachable">
            {state.offLoopback ? t('reachable') : t('loopbackOnly')}
          </p>
          {enabled && state.accessMode.text === 'proxy'
            ? (
              <>
                {field('proxyHeader', 'proxyHeader', 'proxyHeaderHint', 'proxyHeaderPlaceholder')}
                {field('proxyValue', 'proxyValue', 'proxyValueHint', 'proxyValuePlaceholder')}
              </>
            )
            : null}
        </div>

        <div className={css.group} data-testid="proxy-trust-listener">
          <h3 className={css.heading}>{t('listenTitle')}</h3>
          {toggle('listenEnabled', 'listenEnabled', 'listenEnabledHint')}
          {ownListen
            ? (
              <>
                {field('listenAddress', 'listenAddress', 'listenAddressHint', 'listenAddressPlaceholder')}
                {field('listenPort', 'listenPort', 'listenPortHint', 'listenPortPlaceholder', true)}
                {field('listenAllow', 'listenAllow', 'listenAllowHint', 'listenAllowPlaceholder')}
              </>
            )
            : null}
        </div>

        <div className={css.group} data-testid="proxy-trust-browser">
          <h3 className={css.heading}>{t('pageTitle')}</h3>
          {toggle('crossSiteNavigation', 'crossSiteNavigation', 'crossSiteNavigationHint')}
          {toggle('ownsHost', 'ownsHost', 'ownsHostHint')}
        </div>
      </SettingsForm>
    </div>
  )
}
