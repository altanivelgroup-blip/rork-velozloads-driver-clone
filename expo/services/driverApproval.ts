export type ApprovalStatus = 'approved' | 'needs_documents' | 'needs_review' | 'rejected' | 'pending';

export type ApprovalFinding = {
  severity: 'block' | 'review' | 'info';
  code: string;
  message: string;
};

export type ChecklistState = 'pass' | 'missing' | 'expired' | 'review' | 'photo';

export type ChecklistItem = {
  id: string;
  label: string;
  state: ChecklistState;
  detail: string;
};

export type WalletDocument = {
  slug: string;
  docType: string;
  status?: string;
  fields: Record<string, string>;
  photoUrl?: string;
};

export type LocalReview = {
  status: ApprovalStatus;
  findings: ApprovalFinding[];
  checklist: ChecklistItem[];
  fingerprint: string;
  canCallAi: boolean;
  requiredPhotoSlugs: string[];
  dotNumber: string | null;
  mcNumber: string | null;
};

export type StoredApproval = {
  status: Exclude<ApprovalStatus, 'pending'>;
  score: number;
  summary: string;
  findings: ApprovalFinding[];
  fingerprint: string;
  reviewedAt: string;
  model: string | null;
  photosInspected: string[];
};

export type DriverApprovalSnapshot = {
  status: ApprovalStatus;
  score: number;
  summary: string;
  findings: ApprovalFinding[];
  checklist: ChecklistItem[];
  fingerprint: string;
  reviewedAt: string | null;
  model: string | null;
  stale: boolean;
  dotNumber: string | null;
  mcNumber: string | null;
  isApproved: boolean;
};

type RequiredDoc = {
  id: string;
  label: string;
  slugs: string[];
};

const REQUIRED_DOCS: RequiredDoc[] = [
  { id: 'business', label: 'Business', slugs: ['business'] },
  { id: 'cdl', label: 'CDL', slugs: ['cdl', 'cdl-driver-license'] },
  { id: 'insurance', label: 'Insurance', slugs: ['insurance'] },
  { id: 'authority', label: 'Authority', slugs: ['operating-authority'] },
  { id: 'registration', label: 'Registration', slugs: ['registration'] },
];

// A trailer is optional for a vehicle without a trailer. Once its registration
// is supplied, the same evidence and review gate applies to that trailer.
const TRAILER_REGISTRATION: RequiredDoc = { id: 'trailer-registration', label: 'Trailer registration', slugs: ['trailer-documents'] };

function declaredTrailer(documents: WalletDocument[]): WalletDocument | undefined {
  const doc = findRequired(documents, TRAILER_REGISTRATION);
  return doc && (doc.photoUrl || ['trailerVin', 'trailerPlate', 'registrationState', 'registrationType', 'registrationExpiration'].some((key) => Boolean(field(doc, key)))) ? doc : undefined;
}

const PLACEHOLDER = /^(test|testing|example|sample|fake|demo|asdf+|x{3,}|n\/?a|none|tbd|pending|null|undefined|lorem|driver|company)$/i;
const REPEATED_DIGITS = /^(\d)\1{4,}$/;
const SEQUENTIAL = /^(0?1234567|12345678|123456789|0000000|1111111|9999999|0123456)$/;

const STALE_SUMMARY = 'Documents changed since the last check. Approval is paused until you run it again.';
const WAITING_SUMMARY = 'A driver is not approved until this agent clears every required document.';
const INCOMPLETE_SUMMARY = 'Required documents are incomplete, so this profile stays unapproved.';
const BLOCKED_SUMMARY = 'This profile was blocked. Fix the flagged documents before it can be approved.';
const AI_UNAVAILABLE_SUMMARY = 'The approval agent is unavailable. Nothing was approved.';
const PHOTO_UNREAD_SUMMARY = 'The approval agent could not read every required photo, so this profile stays unapproved.';
const AI_REVIEW_SUMMARY = 'The approval agent flagged this profile for a manual review.';
const PASSED_SUMMARY = 'Document screening passed. This is not a government identity verification.';

function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

function field(doc: WalletDocument | undefined, key: string): string {
  return doc?.fields[key]?.trim() ?? '';
}

function looksFake(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/^e\.?g\.?\b/i.test(trimmed)) return true;
  if (PLACEHOLDER.test(trimmed)) return true;
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 5 && (REPEATED_DIGITS.test(digits) || SEQUENTIAL.test(digits));
}

function parseDate(value: string): Date | null {
  const trimmed = value.trim();
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  const month = us ? Number(us[1]) : iso ? Number(iso[2]) : NaN;
  const day = us ? Number(us[2]) : iso ? Number(iso[3]) : NaN;
  const year = us ? Number(us[3]) : iso ? Number(iso[1]) : NaN;
  if (!Number.isInteger(month) || !Number.isInteger(day) || !Number.isInteger(year)) return null;
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date;
}

function startOfToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function findRequired(docs: WalletDocument[], spec: RequiredDoc): WalletDocument | undefined {
  return docs.find((doc) => {
    const slug = slugify(doc.slug || doc.docType);
    const type = slugify(doc.docType);
    return spec.slugs.includes(slug) || spec.slugs.includes(type);
  });
}

function isRequired(doc: WalletDocument): boolean {
  const slug = slugify(doc.slug || doc.docType);
  const type = slugify(doc.docType);
  return REQUIRED_DOCS.some((spec) => spec.slugs.includes(slug) || spec.slugs.includes(type));
}

function hashFingerprint(value: string): string {
  let hash = 5381;
  for (let i = 0; i < value.length; i += 1) {
    hash = ((hash << 5) + hash + value.charCodeAt(i)) | 0;
  }
  return `fp${(hash >>> 0).toString(16)}`;
}

function namesConflict(left: string, right: string): boolean {
  if (left.includes('@') || right.includes('@')) return false;
  const tokens = (value: string) => value.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((part) => part.length > 1);
  const a = tokens(left);
  const b = tokens(right);
  if (a.length === 0 || b.length === 0) return false;
  return a.every((part) => !b.includes(part));
}

function pushExpiration(
  findings: ApprovalFinding[],
  id: string,
  label: string,
  raw: string,
  markedExpired: boolean,
): 'ok' | 'expired' | 'review' | 'missing' {
  if (markedExpired) {
    findings.push({ severity: 'block', code: `${id}-expired`, message: `${label} is marked expired.` });
    return 'expired';
  }
  if (!raw) {
    findings.push({ severity: 'block', code: `${id}-date-missing`, message: `${label} expiration date is missing.` });
    return 'missing';
  }
  const date = parseDate(raw);
  if (!date) {
    findings.push({ severity: 'block', code: `${id}-date-invalid`, message: `${label} expiration date is not valid. Use MM/DD/YYYY.` });
    return 'review';
  }
  if (date < startOfToday()) {
    findings.push({ severity: 'block', code: `${id}-expired`, message: `${label} is expired.` });
    return 'expired';
  }
  const horizon = new Date(startOfToday());
  horizon.setFullYear(horizon.getFullYear() + 10);
  if (date > horizon) {
    findings.push({ severity: 'review', code: `${id}-date-far`, message: `${label} expiration date is unusually far in the future.` });
    return 'review';
  }
  return 'ok';
}

function requireText(
  findings: ApprovalFinding[],
  id: string,
  value: string,
  missingMessage: string,
  fakeMessage: string,
): void {
  if (!value) {
    findings.push({ severity: 'block', code: `${id}-missing-field`, message: missingMessage });
    return;
  }
  if (looksFake(value)) {
    findings.push({ severity: 'block', code: `${id}-placeholder`, message: fakeMessage });
  }
}

function checklistState(id: string, present: boolean, hasPhoto: boolean, findings: ApprovalFinding[]): ChecklistState {
  if (!present) return 'missing';
  if (!hasPhoto) return 'photo';
  if (findings.some((finding) => finding.code.startsWith(`${id}-`) && finding.code.includes('expired'))) return 'expired';
  if (findings.some((finding) => finding.code.startsWith(id) && finding.severity !== 'info')) return 'review';
  return 'pass';
}

function detailFor(state: ChecklistState): string {
  if (state === 'pass') return 'On file';
  if (state === 'photo') return 'Photo required';
  if (state === 'expired') return 'Expired';
  if (state === 'review') return 'Review';
  return 'Missing';
}

function localStatus(findings: ApprovalFinding[]): ApprovalStatus {
  const blocks = findings.filter((finding) => finding.severity === 'block');
  if (blocks.some((finding) => finding.code === 'authority-revoked' || finding.code.endsWith('-placeholder'))) return 'rejected';
  if (blocks.length > 0) return 'needs_documents';
  if (findings.some((finding) => finding.severity === 'review')) return 'needs_review';
  return 'approved';
}

function reviewExtras(docs: WalletDocument[], findings: ApprovalFinding[]): void {
  docs.filter((doc) => !isRequired(doc)).forEach((doc) => {
    if ((doc.status ?? '').toLowerCase() === 'expired') {
      findings.push({ severity: 'block', code: 'extra-expired', message: 'A saved document is marked expired.' });
    }
    const suspicious = Object.entries(doc.fields).some(([key, value]) => key !== 'notes' && looksFake(value));
    if (suspicious) {
      findings.push({ severity: 'review', code: 'extra-placeholder', message: 'Another saved document contains placeholder text.' });
    }
  });
}

/** Deterministic wallet screen. An AI result cannot override these blocks. */
export function reviewDriverDocuments(input: { displayName?: string; documents: WalletDocument[] }): LocalReview {
  const findings: ApprovalFinding[] = [];
  const documents = input.documents;
  const business = findRequired(documents, REQUIRED_DOCS[0]);
  const cdl = findRequired(documents, REQUIRED_DOCS[1]);
  const insurance = findRequired(documents, REQUIRED_DOCS[2]);
  const authority = findRequired(documents, REQUIRED_DOCS[3]);
  const registration = findRequired(documents, REQUIRED_DOCS[4]);
  const trailer = declaredTrailer(documents);

  if (!business) findings.push({ severity: 'block', code: 'business-missing', message: 'Business record is missing.' });
  else {
    if (!business.photoUrl) findings.push({ severity: 'block', code: 'business-photo', message: 'Business photo is missing. Typed fields alone cannot approve a driver.' });
    requireText(findings, 'business-name', field(business, 'companyLegalName'), 'Company legal name is missing.', 'Company legal name looks like a placeholder.');
    requireText(findings, 'business-owner', field(business, 'ownerOperatorName'), 'Owner name is missing.', 'Owner name looks like a placeholder.');
    if (field(business, 'w9Status') !== 'On File') findings.push({ severity: 'block', code: 'business-w9', message: 'W-9 is not on file.' });
    if (!/^\d{4}$/.test(field(business, 'einLast4'))) findings.push({ severity: 'block', code: 'business-ein', message: 'EIN last 4 is missing or invalid.' });
    if ((business.status ?? '').toLowerCase() === 'expired') findings.push({ severity: 'block', code: 'business-expired', message: 'Business record is marked expired.' });
  }

  if (!cdl) findings.push({ severity: 'block', code: 'cdl-missing', message: 'CDL is missing.' });
  else {
    if (!cdl.photoUrl) findings.push({ severity: 'block', code: 'cdl-photo', message: 'CDL photo is missing. Typed fields alone cannot approve a driver.' });
    requireText(findings, 'cdl-license', field(cdl, 'licenseNumber'), 'License number is missing.', 'License number looks like a placeholder.');
    requireText(findings, 'cdl-state', field(cdl, 'state'), 'License state is missing.', 'License state looks like a placeholder.');
    pushExpiration(findings, 'cdl', 'CDL', field(cdl, 'expirationDate'), (cdl.status ?? '').toLowerCase() === 'expired');
  }

  if (!insurance) findings.push({ severity: 'block', code: 'insurance-missing', message: 'Insurance record is missing.' });
  else {
    if (!insurance.photoUrl) findings.push({ severity: 'block', code: 'insurance-photo', message: 'Insurance photo is missing. Typed fields alone cannot approve a driver.' });
    requireText(findings, 'insurance-provider', field(insurance, 'provider'), 'Insurance provider is missing.', 'Insurance provider looks like a placeholder.');
    requireText(findings, 'insurance-policy', field(insurance, 'policyNumber'), 'Policy number is missing.', 'Policy number looks like a placeholder.');
    pushExpiration(findings, 'insurance', 'Insurance', field(insurance, 'expirationDate'), (insurance.status ?? '').toLowerCase() === 'expired');
  }

  const authorityStatus = field(authority, 'authorityStatus').toLowerCase();
  if (!authority) findings.push({ severity: 'block', code: 'authority-missing', message: 'Operating authority record is missing.' });
  else {
    if (!authority.photoUrl) findings.push({ severity: 'block', code: 'authority-photo', message: 'Operating authority photo is missing. Typed fields alone cannot approve a driver.' });
    requireText(findings, 'authority-dot', field(authority, 'dotNumber'), 'DOT number is missing.', 'DOT number looks like a placeholder.');
    requireText(findings, 'authority-mc', field(authority, 'mcNumber'), 'MC number is missing.', 'MC number looks like a placeholder.');
    if (!authorityStatus) findings.push({ severity: 'block', code: 'authority-status', message: 'Operating authority status is missing.' });
    else if (authorityStatus === 'revoked') findings.push({ severity: 'block', code: 'authority-revoked', message: 'Operating authority is revoked.' });
    else if (authorityStatus !== 'active') findings.push({ severity: 'block', code: 'authority-inactive', message: 'Operating authority is not active.' });
  }

  if (!registration) findings.push({ severity: 'block', code: 'registration-missing', message: 'Registration record is missing.' });
  else {
    if (!registration.photoUrl) findings.push({ severity: 'block', code: 'registration-photo', message: 'Registration photo is missing. Typed fields alone cannot approve a driver.' });
    requireText(findings, 'registration-plate', field(registration, 'plateNumber'), 'Plate number is missing.', 'Plate number looks like a placeholder.');
    requireText(findings, 'registration-state', field(registration, 'state'), 'Registration state is missing.', 'Registration state looks like a placeholder.');
    if (field(registration, 'unit').toLowerCase() === 'trailer') {
      findings.push({ severity: 'block', code: 'registration-truck-required', message: 'Truck registration is required. Save trailer registration separately in Trailer Documents.' });
    }
    pushExpiration(findings, 'registration', 'Registration', field(registration, 'expirationDate'), (registration.status ?? '').toLowerCase() === 'expired');
    const vin = field(registration, 'vin');
    if (vin && !/^[A-HJ-NPR-Z0-9]{17}$/i.test(vin)) {
      findings.push({ severity: 'block', code: 'registration-vin', message: 'VIN is not a valid 17-character VIN.' });
    }
  }

  if (trailer) {
    const id = TRAILER_REGISTRATION.id;
    if (!trailer.photoUrl) findings.push({ severity: 'block', code: `${id}-photo`, message: 'Trailer registration photo is missing.' });
    requireText(findings, `${id}-plate`, field(trailer, 'trailerPlate'), 'Trailer plate is missing.', 'Trailer plate looks like a placeholder.');
    requireText(findings, `${id}-state`, field(trailer, 'registrationState'), 'Trailer registration state is missing.', 'Trailer registration state looks like a placeholder.');
    if (!/^[A-HJ-NPR-Z0-9]{17}$/i.test(field(trailer, 'trailerVin'))) {
      findings.push({ severity: 'block', code: `${id}-vin`, message: 'Trailer VIN must be a valid 17-character VIN.' });
    }
    const mode = field(trailer, 'registrationType') || 'Standard';
    const expired = (trailer.status ?? '').toLowerCase() === 'expired';
    if (mode === 'Permanent') {
      if (expired) findings.push({ severity: 'block', code: `${id}-expired`, message: 'Trailer registration is marked expired.' });
      if (field(trailer, 'registrationExpiration')) findings.push({ severity: 'block', code: `${id}-date-conflict`, message: 'Permanent trailer registration must not have an expiration date.' });
    } else if (mode === 'Standard') {
      pushExpiration(findings, id, 'Trailer registration', field(trailer, 'registrationExpiration'), expired);
    } else {
      findings.push({ severity: 'block', code: `${id}-type`, message: 'Select standard or permanent trailer registration.' });
    }
    if (registration?.photoUrl && registration.photoUrl === trailer.photoUrl) {
      findings.push({ severity: 'block', code: `${id}-duplicate-photo`, message: 'Truck and trailer must have separate registration photos.' });
    }
  }

  const owner = field(business, 'ownerOperatorName');
  if (owner && input.displayName && namesConflict(owner, input.displayName)) {
    findings.push({ severity: 'review', code: 'name-mismatch', message: 'Owner name does not match the signed-in profile.' });
  }

  reviewExtras(documents, findings);

  const pairs: Array<[RequiredDoc, WalletDocument | undefined]> = [
    [REQUIRED_DOCS[0], business],
    [REQUIRED_DOCS[1], cdl],
    [REQUIRED_DOCS[2], insurance],
    [REQUIRED_DOCS[3], authority],
    [REQUIRED_DOCS[4], registration],
  ];
  if (trailer) pairs.push([TRAILER_REGISTRATION, trailer]);
  const checklist: ChecklistItem[] = pairs.map(([spec, doc]) => {
    const state = checklistState(spec.id, Boolean(doc), Boolean(doc?.photoUrl), findings);
    return { id: spec.id, label: spec.label, state, detail: detailFor(state) };
  });
  const requiredPhotoSlugs = pairs.flatMap(([spec, doc]) => (doc?.photoUrl ? [spec.id] : []));
  const fingerprintSource = documents
    .map((doc) => {
      const fields = Object.keys(doc.fields).sort().map((key) => `${key}=${doc.fields[key].trim()}`).join('&');
      return `${slugify(doc.slug)}|${doc.status ?? ''}|${doc.photoUrl ?? ''}|${fields}`;
    })
    .sort()
    .join('\n');

  return {
    status: localStatus(findings),
    findings,
    checklist,
    fingerprint: hashFingerprint(fingerprintSource),
    canCallAi: requiredPhotoSlugs.length > 0,
    requiredPhotoSlugs: pairs.map(([spec]) => spec.id),
    dotNumber: field(authority, 'dotNumber') || null,
    mcNumber: field(authority, 'mcNumber') || null,
  };
}

export function approvalScore(findings: ApprovalFinding[], approved: boolean): number {
  if (approved) return 92;
  const penalty = findings.reduce((total, finding) => total + (finding.severity === 'block' ? 16 : finding.severity === 'review' ? 8 : 0), 0);
  return Math.max(4, Math.min(78, 100 - penalty));
}

/** A saved approval counts only when today's checks still pass and the wallet is unchanged. */
export function approvalHolds(local: LocalReview, stored: StoredApproval | null): boolean {
  return stored?.status === 'approved'
    && stored.fingerprint === local.fingerprint
    && local.status === 'approved'
    && (!local.requiredPhotoSlugs.includes(TRAILER_REGISTRATION.id) || stored.photosInspected.includes(TRAILER_REGISTRATION.id));
}

export function composeSnapshot(local: LocalReview, stored: StoredApproval | null): DriverApprovalSnapshot {
  const fingerprintMatches = stored?.fingerprint === local.fingerprint;
  const stale = Boolean(stored) && !fingerprintMatches;
  const localPasses = local.status === 'approved';
  const holds = approvalHolds(local, stored);
  // A stored approval cannot override today's blocks or review findings.
  const current = fingerprintMatches && localPasses && (stored?.status !== 'approved' || holds) ? stored : null;
  const status: ApprovalStatus = !localPasses
    ? local.status
    : holds
      ? 'approved'
      : current?.status ?? 'pending';
  const findings = !localPasses ? local.findings : current?.findings ?? local.findings;
  return {
    status,
    score: holds ? (stored?.score ?? approvalScore(findings, true)) : approvalScore(findings, false),
    summary: !localPasses
      ? summaryForStatus(local.status, false, false)
      : current?.summary ?? (stale ? STALE_SUMMARY : WAITING_SUMMARY),
    findings,
    checklist: local.checklist,
    fingerprint: local.fingerprint,
    reviewedAt: current?.reviewedAt ?? null,
    model: current?.model ?? null,
    stale,
    dotNumber: local.dotNumber,
    mcNumber: local.mcNumber,
    isApproved: holds,
  };
}

export function summaryForStatus(status: ApprovalStatus, aiFailed: boolean, photosUnread: boolean): string {
  if (status === 'approved') return PASSED_SUMMARY;
  if (aiFailed) return AI_UNAVAILABLE_SUMMARY;
  if (photosUnread) return PHOTO_UNREAD_SUMMARY;
  if (status === 'rejected') return BLOCKED_SUMMARY;
  if (status === 'needs_review') return AI_REVIEW_SUMMARY;
  return INCOMPLETE_SUMMARY;
}

export type ScreeningVerdict = {
  decision: 'approve' | 'needs_review' | 'reject';
  photosReadable: boolean;
  suspicious: boolean;
  findings: Array<{ severity: ApprovalFinding['severity']; message: string }>;
};

/** Drop a saved approval when today's checks fail or the wallet changed. Does not call AI. */
export function downgradeApproval(local: LocalReview): StoredApproval {
  const changedButClean = local.status === 'approved';
  const status: StoredApproval['status'] = changedButClean || local.status === 'pending' ? 'needs_review' : local.status;
  return {
    status,
    score: approvalScore(local.findings, false),
    summary: changedButClean ? STALE_SUMMARY : summaryForStatus(status, false, false),
    findings: local.findings.slice(0, 12),
    fingerprint: local.fingerprint,
    reviewedAt: new Date().toISOString(),
    model: null,
    photosInspected: [],
  };
}

/** Local blocks are final. The model can hold or reject, never upgrade a failed wallet. */
export function decideApproval(
  local: LocalReview,
  ai: ScreeningVerdict | null,
  photosInspected: string[],
  aiFailed: boolean,
  model: string | null,
  failureSummary?: string,
): StoredApproval {
  const findings: ApprovalFinding[] = [...local.findings];
  ai?.findings.slice(0, 6).forEach((finding) => {
    const message = finding.message.trim().slice(0, 220);
    if (message) findings.push({ severity: finding.severity, code: 'ai', message });
  });
  const unread = local.requiredPhotoSlugs.filter((slug) => !photosInspected.includes(slug));
  const photosUnread = unread.length > 0;
  if (photosUnread && local.canCallAi) {
    findings.push({
      severity: 'review',
      code: 'photo-unread',
      message: 'The approval agent could not read every required photo, so this profile stays unapproved.',
    });
  }

  let status: StoredApproval['status'];
  if (local.status === 'rejected' || ai?.decision === 'reject') status = 'rejected';
  else if (local.status === 'needs_documents') status = 'needs_documents';
  else if (local.status !== 'approved') status = 'needs_review';
  else if (!aiFailed && !photosUnread && ai?.decision === 'approve' && ai.photosReadable && !ai.suspicious) status = 'approved';
  else status = 'needs_review';

  const summary = failureSummary
    ?? (local.status === 'needs_documents' || local.status === 'rejected'
      ? summaryForStatus(status, false, false)
      : summaryForStatus(status, aiFailed, photosUnread));

  return {
    status,
    score: approvalScore(findings, status === 'approved'),
    summary,
    findings: findings.slice(0, 12),
    fingerprint: local.fingerprint,
    reviewedAt: new Date().toISOString(),
    model,
    photosInspected,
  };
}

export function walletDocumentFromRecord(id: string, data: Record<string, unknown>): WalletDocument {
  const fields: Record<string, string> = {};
  Object.entries(data).forEach(([key, value]) => {
    if (typeof value === 'string' && key !== 'docType' && key !== 'status') fields[key] = value;
  });
  if (!fields.expirationDate && typeof data.expiresAtIso === 'string') {
    fields.expirationDate = data.expiresAtIso.slice(0, 10);
  }
  const attachment = data.attachment;
  let photoUrl: string | undefined;
  if (attachment && typeof attachment === 'object' && 'url' in attachment) {
    const url = (attachment as { url?: unknown }).url;
    if (typeof url === 'string' && url.startsWith('https://')) photoUrl = url;
  }
  return {
    slug: id,
    docType: typeof data.docType === 'string' ? data.docType : id,
    status: typeof data.status === 'string' ? data.status : undefined,
    fields,
    photoUrl,
  };
}

export function parseStoredApproval(raw: unknown): StoredApproval | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const status = data.status;
  if (status !== 'approved' && status !== 'needs_documents' && status !== 'needs_review' && status !== 'rejected') return null;
  if (typeof data.fingerprint !== 'string' || typeof data.summary !== 'string' || typeof data.reviewedAt !== 'string') return null;
  const findings = Array.isArray(data.findings)
    ? data.findings.flatMap((item) => {
        if (!item || typeof item !== 'object') return [];
        const finding = item as Record<string, unknown>;
        const severity = finding.severity;
        if ((severity !== 'block' && severity !== 'review' && severity !== 'info') || typeof finding.message !== 'string') return [];
        const parsed: ApprovalFinding = {
          severity,
          code: typeof finding.code === 'string' ? finding.code : 'saved',
          message: finding.message.slice(0, 240),
        };
        return [parsed];
      })
    : [];
  return {
    status,
    score: typeof data.score === 'number' ? data.score : approvalScore(findings, status === 'approved'),
    summary: data.summary,
    findings: findings.slice(0, 12),
    fingerprint: data.fingerprint,
    reviewedAt: data.reviewedAt,
    model: typeof data.model === 'string' ? data.model : null,
    photosInspected: Array.isArray(data.photosInspected) ? data.photosInspected.filter((item): item is string => typeof item === 'string') : [],
  };
}

export function approvalPhotoTargets(documents: WalletDocument[]): Array<{ id: string; label: string; url: string }> {
  const specs = declaredTrailer(documents) ? [...REQUIRED_DOCS, TRAILER_REGISTRATION] : REQUIRED_DOCS;
  return specs.flatMap((spec) => {
    const match = findRequired(documents, spec);
    return match?.photoUrl ? [{ id: spec.id, label: spec.label, url: match.photoUrl }] : [];
  });
}

export function modelLabel(model: string | null): string {
  if (model === 'anthropic/claude-sonnet-5') return 'Claude Sonnet 5';
  if (model === 'anthropic/claude-haiku-4.5') return 'Claude Haiku 4.5';
  return 'Rork Toolkit';
}
