/** Browsers cannot schedule local notifications without a push service, so there are no reminders. */
export async function ensurePermission(): Promise<boolean> {
  return false;
}

export async function scheduleReminders() {}
