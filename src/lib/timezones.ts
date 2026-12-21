export const TIMEZONES: string[] =
  typeof Intl.supportedValuesOf === 'function'
    ? Intl.supportedValuesOf('timeZone')
    : ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'UTC']

export const browserTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York'
