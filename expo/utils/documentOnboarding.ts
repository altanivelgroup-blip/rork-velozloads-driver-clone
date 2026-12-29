// Presentation-only onboarding window. Never use this client-side clock to grant access.
export const DOCUMENT_ONBOARDING_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;
type WindowState = { kind: 'legacy' } | { kind: 'active' | 'ended'; daysRemaining: number; elapsedDays: number };
type ApprovalState = 'approved' | 'needs_documents' | 'needs_review' | 'rejected' | 'pending';
type ChecklistEntry = { state: string };

export function onboardingStartMillis(raw: unknown): number | null {
  if (!raw || typeof raw !== 'object') return null;
  try {
    const millis = raw instanceof Date ? raw.getTime()
      : 'toMillis' in raw && typeof raw.toMillis === 'function' ? raw.toMillis() : null;
    return typeof millis === 'number' && Number.isFinite(millis) && millis > 0 ? millis : null;
  } catch { return null; }
}

export function documentOnboardingWindow(startedAt: unknown, nowMs: number): WindowState {
  const start = onboardingStartMillis(startedAt);
  if (start === null || !Number.isFinite(nowMs)) return { kind: 'legacy' };
  const elapsed = Math.max(0, nowMs - start);
  const remaining = DOCUMENT_ONBOARDING_DAYS * DAY_MS - elapsed;
  return { kind: remaining > 0 ? 'active' : 'ended', daysRemaining: Math.max(0, Math.ceil(remaining / DAY_MS)),
    elapsedDays: Math.min(DOCUMENT_ONBOARDING_DAYS, Math.floor(elapsed / DAY_MS)) };
}

export function documentChecklistProgress(checklist: readonly ChecklistEntry[] | undefined) {
  if (!checklist?.length) return null;
  const complete = checklist.filter(item => item.state === 'pass').length;
  return { complete, total: checklist.length, percent: Math.round(complete / checklist.length * 100) };
}

export function documentOnboardingStatus(input: { hydrated: boolean; running: boolean; error: boolean; isApproved: boolean;
  status?: ApprovalState; window: WindowState; }): string {
  if (input.running || !input.hydrated) return 'Checking documents…';
  if (input.error) return 'Check unavailable';
  if (input.isApproved && input.status === 'approved') return 'Approved';
  if (input.status === 'rejected') return 'Restricted';
  if (input.status === 'needs_review') return 'Review needed';
  if (input.status === 'needs_documents') return input.window.kind === 'active' ? 'Onboarding' : 'Documents needed';
  if (input.status === 'pending') return 'Ready for screening';
  return 'Verification pending';
}

export function documentReminder(window: WindowState): string {
  if (window.kind === 'legacy') return 'Complete your remaining document requirements at your own pace.';
  if (window.kind === 'ended') return 'Your initial document completion period has ended. Your account and saved documents remain available.';
  if (window.daysRemaining <= 2) return 'Your completion period is almost over. Finish the remaining documents when possible.';
  if (window.elapsedDays >= 7) return 'You are halfway through the completion period. Review any outstanding documents.';
  return 'Complete your document checklist during your 14-day period. You can still finish after the period ends.';
}
