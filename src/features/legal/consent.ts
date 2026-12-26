import { deleteSetting, getSetting, setSetting } from '../../db/repositories/settings';
import type { AppDb } from '../../db/types';
import { toLocalIso } from '../../lib/date';
import { LEGAL_VERSION } from './documents';

export const LEGAL_CONSENT_VERSION_KEY = 'legal_consent_version';
export const LEGAL_CONSENT_AT_KEY = 'legal_consent_at';

export interface LegalConsentInfo {
  accepted: boolean;
  version: string | null;
  acceptedAt: string | null;
}

export function getLegalConsentInfo(db: AppDb): LegalConsentInfo {
  const version = getSetting(db, LEGAL_CONSENT_VERSION_KEY);
  const acceptedAt = getSetting(db, LEGAL_CONSENT_AT_KEY);
  return { accepted: version === LEGAL_VERSION, version, acceptedAt };
}

export function hasAcceptedLegal(db: AppDb): boolean {
  return getSetting(db, LEGAL_CONSENT_VERSION_KEY) === LEGAL_VERSION;
}

export function acceptLegal(db: AppDb, nowIso: string = toLocalIso(new Date())): void {
  setSetting(db, LEGAL_CONSENT_VERSION_KEY, LEGAL_VERSION);
  setSetting(db, LEGAL_CONSENT_AT_KEY, nowIso);
}

export function revokeLegalConsent(db: AppDb): void {
  deleteSetting(db, LEGAL_CONSENT_VERSION_KEY);
  deleteSetting(db, LEGAL_CONSENT_AT_KEY);
}
