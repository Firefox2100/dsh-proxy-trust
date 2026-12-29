import { describe, expect, it } from 'vitest'
import {
  accessModeField,
  listField,
  listenAddressField,
  listenAllowField,
  listenPortField,
  proxyHeaderField,
  proxyValueField,
  switchField,
} from '../src/client/settings/fields.ts'
import { normalizeCidr } from '../src/shared/net.ts'

describe('switchField', () => {
  const spec = switchField('ownsHost')

  it('formats the stored value and clears when switched off', () => {
    expect(spec.format(true)).toBe('true')
    expect(spec.format(undefined)).toBe('false')
    expect(spec.parse('true')).toEqual({ kind: 'set', value: true })
    expect(spec.parse('false')).toEqual({ kind: 'clear' })
    expect(spec.parse('')).toEqual({ kind: 'clear' })
  })
})

describe('accessModeField', () => {
  const spec = accessModeField('accessMode')

  it('shows an unknown stored value as native and refuses an unknown one', () => {
    expect(spec.format('open')).toBe('open')
    expect(spec.format('bogus')).toBe('native')
    expect(spec.format(undefined)).toBe('native')
    expect(spec.parse('proxy')).toEqual({ kind: 'set', value: 'proxy' })
    expect(spec.parse('')).toBeUndefined()
    expect(spec.parse('bogus')).toBeUndefined()
  })
})

describe('proxyHeaderField', () => {
  const spec = proxyHeaderField('proxyHeader')

  it('lowercases a token header name, clears an empty one and refuses anything else', () => {
    expect(spec.format('X-Trust')).toBe('X-Trust')
    expect(spec.format(undefined)).toBe('')
    expect(spec.parse('  X-Trust ')).toEqual({ kind: 'set', value: 'x-trust' })
    expect(spec.parse('  ')).toEqual({ kind: 'clear' })
    expect(spec.parse('not a token')).toBeUndefined()
  })
})

describe('proxyValueField', () => {
  const spec = proxyValueField('proxyValue')

  it('stores the trimmed value and clears an empty one', () => {
    expect(spec.format('secret')).toBe('secret')
    expect(spec.format(undefined)).toBe('')
    expect(spec.parse(' secret ')).toEqual({ kind: 'set', value: 'secret' })
    expect(spec.parse('   ')).toEqual({ kind: 'clear' })
  })
})

describe('listField', () => {
  const spec = listField('listenAllow', normalizeCidr)

  it('splits entries on whitespace and commas, clearing an empty text', () => {
    expect(spec.parse('192.0.2.0/24, 198.51.100.7')).toEqual({ kind: 'set', value: ['192.0.2.0/24', '198.51.100.7'] })
    expect(spec.parse('  , ')).toEqual({ kind: 'clear' })
  })

  it('refuses the whole list when one entry does not normalize', () => {
    expect(spec.parse('192.0.2.0/24 nope')).toBeUndefined()
  })

  it('formats only the string entries of a stored list', () => {
    expect(spec.format(['192.0.2.0/24', 42] as never)).toBe('192.0.2.0/24')
    expect(spec.format(undefined)).toBe('')
  })
})

describe('listenAddressField', () => {
  it('keeps an IP literal, clears an empty one and refuses a host name', () => {
    expect(listenAddressField.parse(' 192.168.1.20 ')).toEqual({ kind: 'set', value: '192.168.1.20' })
    expect(listenAddressField.parse('')).toEqual({ kind: 'clear' })
    expect(listenAddressField.parse('example.test')).toBeUndefined()
  })
})

describe('listenPortField', () => {
  it('accepts 1 to 65535 and clears an empty value', () => {
    expect(listenPortField.parse('3081')).toEqual({ kind: 'set', value: 3081 })
    expect(listenPortField.format(3081)).toBe('3081')
    expect(listenPortField.format(undefined)).toBe('')
    expect(listenPortField.parse('')).toEqual({ kind: 'clear' })
  })

  it('refuses ports outside the range and non-numeric text', () => {
    for (const text of ['0', '65536', '-1', '30.5', 'abc']) {
      expect(listenPortField.parse(text)).toBeUndefined()
    }
  })
})

describe('listenAllowField', () => {
  it('normalizes addresses and prefixes', () => {
    expect(listenAllowField.parse('127.0.0.1, fd00::/8')).toEqual({ kind: 'set', value: ['127.0.0.1', 'fd00::/8'] })
  })
})
