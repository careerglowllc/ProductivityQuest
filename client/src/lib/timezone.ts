const canonical = (zone: string) => {
  try { return new Intl.DateTimeFormat("en-US", { timeZone: zone }).resolvedOptions().timeZone; } catch { return zone; }
};

/**
 * The device's time zone, named the way `listed` names it. Browsers report some zones by an older alias
 * (Asia/Saigon for Asia/Ho_Chi_Minh, Asia/Calcutta for Asia/Kolkata), which would match nothing in the list.
 */
export function detectTimeZone(listed: readonly string[], detected = Intl.DateTimeFormat().resolvedOptions().timeZone): string {
  const same = canonical(detected);
  return listed.find(zone => zone === detected) ?? listed.find(zone => canonical(zone) === same) ?? detected;
}
